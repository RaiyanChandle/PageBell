"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConsoleApiError, formatLocalTime, newActionKey, ownerFetch } from "./api";

interface ConversationSummary {
  id: string;
  state: "bot" | "waiting" | "human" | "closed";
  waitingReason: string | null;
  humanRequestedAt: string | null;
  controlVersion: number;
  lastMessageAt: string;
  excerpt: string;
  matchedMessageId: string | null;
}

interface SearchResponse {
  conversations: ConversationSummary[];
  queueCounts: {
    waiting: number;
    bot: number;
    human: number;
    closed: number;
    all: number;
  };
  nextCursor: string | null;
}

interface Citation {
  unitIndex: number;
  title: string;
  revision: number;
  page: number | null;
  excerpt: string;
}

interface TranscriptMessage {
  id: string;
  seq: number;
  role: "visitor" | "assistant" | "owner" | "system";
  kind: string;
  status: string;
  body: string;
  createdAt: string;
  citations: Citation[];
}

interface ConversationDetail {
  conversationId: string;
  state: "bot" | "waiting" | "human" | "closed";
  waitingReason: string | null;
  humanRequestedAt: string | null;
  controlVersion: number;
  messages: TranscriptMessage[];
  hasOlder: boolean;
  olderBeforeSeq: number | null;
}

const STATE_LABELS: Record<string, string> = {
  waiting: "Waiting",
  bot: "AI",
  human: "Human",
  closed: "Closed",
};

const REASON_LABELS: Record<string, string> = {
  visitor_request: "Visitor asked for a person",
  knowledge_gap: "Missing shop answer",
  service_error: "Service interruption",
};

export function InboxTab(props: {
  csrfToken: string;
  timezone: string;
  selectedConversationId: string | null;
  aroundMessageId: string | null;
  refreshSignal: number;
  onSelectConversation: (id: string | null, aroundMsgId?: string | null) => void;
  onCountsChange: (waitingCount: number) => void;
  onUnauthorized: () => void;
}) {
  const [stateFilter, setStateFilter] = useState<"waiting" | "all" | "bot" | "human" | "closed">("waiting");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [list, setList] = useState<ConversationSummary[]>([]);
  const [counts, setCounts] = useState({ waiting: 0, bot: 0, human: 0, closed: 0, all: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const loadList = useCallback(
    async (cursor?: string) => {
      if (!cursor) setLoadingList(true);
      setListError(null);
      try {
        const res = await ownerFetch<SearchResponse>("/api/owner/conversations/search", {
          method: "POST",
          csrfToken: props.csrfToken,
          body: {
            state: stateFilter,
            q: activeQuery || undefined,
            cursor,
          },
        });
        setCounts(res.queueCounts);
        props.onCountsChange(res.queueCounts.waiting);
        setNextCursor(res.nextCursor);
        setList((prev) => (cursor ? [...prev, ...res.conversations] : res.conversations));
      } catch (err) {
        if (err instanceof ConsoleApiError && err.status === 401) {
          props.onUnauthorized();
          return;
        }
        setListError(err instanceof Error ? err.message : "Failed to load conversations.");
      } finally {
        setLoadingList(false);
      }
    },
    [props, stateFilter, activeQuery]
  );

  const loadDetail = useCallback(
    async (convId: string, opts?: { beforeSeq?: number; aroundMessageId?: string | null }) => {
      setLoadingDetail(true);
      setDetailError(null);
      try {
        const params = new URLSearchParams();
        if (opts?.beforeSeq) params.set("beforeSeq", String(opts.beforeSeq));
        if (opts?.aroundMessageId) params.set("aroundMessageId", opts.aroundMessageId);
        const qs = params.toString();
        const res = await ownerFetch<ConversationDetail>(
          `/api/owner/conversations/${encodeURIComponent(convId)}${qs ? `?${qs}` : ""}`
        );
        setDetail((prev) => {
          if (opts?.beforeSeq && prev && prev.conversationId === convId) {
            const seen = new Set(prev.messages.map((m) => m.id));
            const merged = [...res.messages.filter((m) => !seen.has(m.id)), ...prev.messages];
            return { ...res, messages: merged };
          }
          return res;
        });
      } catch (err) {
        if (err instanceof ConsoleApiError && err.status === 401) {
          props.onUnauthorized();
          return;
        }
        setDetailError(err instanceof Error ? err.message : "Failed to load transcript.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [props]
  );

  useEffect(() => {
    void loadList();
  }, [loadList, props.refreshSignal]);

  useEffect(() => {
    if (props.selectedConversationId) {
      setConfirmClose(false);
      void loadDetail(props.selectedConversationId, {
        aroundMessageId: props.aroundMessageId,
      });
    } else {
      setDetail(null);
    }
  }, [props.selectedConversationId, props.aroundMessageId, props.refreshSignal, loadDetail]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  }

  async function handleControl(action: "take" | "return" | "close") {
    if (!detail) return;
    setActionBusy(true);
    setDetailError(null);
    try {
      await ownerFetch(`/api/owner/conversations/${encodeURIComponent(detail.conversationId)}/control`, {
        method: "POST",
        csrfToken: props.csrfToken,
        idempotencyKey: newActionKey(),
        body: {
          action,
          expectedControlVersion: detail.controlVersion,
        },
      });
      setConfirmClose(false);
      await loadDetail(detail.conversationId);
      await loadList();
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 409) {
        setDetailError("Conversation updated in another tab. Refreshed controls.");
        await loadDetail(detail.conversationId);
      } else {
        setDetailError(err instanceof Error ? err.message : "Action failed.");
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    const text = replyDraft.trim();
    if (!text) return;

    setActionBusy(true);
    setDetailError(null);
    try {
      await ownerFetch(`/api/owner/conversations/${encodeURIComponent(detail.conversationId)}/messages`, {
        method: "POST",
        csrfToken: props.csrfToken,
        idempotencyKey: newActionKey(),
        body: {
          text,
          expectedControlVersion: detail.controlVersion,
        },
      });
      setReplyDraft("");
      await loadDetail(detail.conversationId);
      await loadList();
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 409) {
        setDetailError("Conversation state changed. Your draft was kept—review before sending.");
        await loadDetail(detail.conversationId);
      } else {
        setDetailError(err instanceof Error ? err.message : "Failed to send reply.");
      }
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 md:h-full md:min-h-0 md:overflow-hidden lg:grid-cols-12">
      {/* List Pane */}
      <section
        aria-label="Conversations"
        className={`flex flex-col border-stone-300 bg-white md:min-h-0 md:overflow-hidden lg:col-span-4 lg:border-r ${
          props.selectedConversationId ? "hidden lg:flex" : "flex"
        }`}
      >
        <div className="border-b border-stone-300 p-3">
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search messages…"
              aria-label="Search messages"
              className="w-full border border-stone-400 px-3 py-1.5 text-sm text-stone-900 focus:border-orange-600 focus:outline-none"
            />
            <button
              type="submit"
              className="border border-stone-400 bg-stone-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-800 hover:border-orange-600 hover:text-orange-800"
            >
              Search
            </button>
          </form>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {(["waiting", "all", "bot", "human", "closed"] as const).map((st) => {
              const count = counts[st];
              const active = stateFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStateFilter(st)}
                  className={`border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                    active
                      ? "border-orange-800 bg-orange-700 text-white"
                      : "border-stone-300 bg-stone-100 text-stone-700 hover:border-orange-500"
                  }`}
                >
                  {st === "all" ? "All" : STATE_LABELS[st]} ({count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 divide-y divide-stone-100 overflow-y-auto">
          {loadingList && list.length === 0 && (
            <p className="p-4 text-sm text-slate-500">Loading conversations…</p>
          )}
          {listError && (
            <div className="p-4 text-sm text-red-700">
              <p>{listError}</p>
              <button
                type="button"
                onClick={() => void loadList()}
                className="mt-2 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700"
              >
                Retry
              </button>
            </div>
          )}
          {!loadingList && !listError && list.length === 0 && (
            <div className="p-6 text-center text-sm text-slate-600">
              {activeQuery ? (
                <>
                  <p>No conversations match “{activeQuery}”.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setActiveQuery("");
                    }}
                    className="mt-2 text-xs font-medium text-slate-900 underline"
                  >
                    Clear search
                  </button>
                </>
              ) : stateFilter === "waiting" ? (
                <>
                  <p>No one is waiting.</p>
                  <button
                    type="button"
                    onClick={() => setStateFilter("all")}
                    className="mt-2 text-xs font-medium text-slate-900 underline"
                  >
                    View all conversations
                  </button>
                </>
              ) : (
                <p>No conversations yet.</p>
              )}
            </div>
          )}

          {list.map((c) => {
            const selected = props.selectedConversationId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => props.onSelectConversation(c.id, c.matchedMessageId)}
                className={`block w-full border-l-4 px-4 py-3 text-left hover:bg-stone-50 ${
                  selected ? "border-orange-600 bg-orange-50/70" : "border-transparent"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="border border-stone-300 bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-stone-800">
                    {STATE_LABELS[c.state]}
                  </span>
                  <span className="text-[11px] text-stone-500">
                    {formatLocalTime(c.lastMessageAt, props.timezone)}
                  </span>
                </div>
                {c.waitingReason && (
                  <p className="mt-1 text-[11px] font-semibold text-orange-800">
                    {REASON_LABELS[c.waitingReason] ?? c.waitingReason}
                  </p>
                )}
                <p className="mt-1 line-clamp-2 text-xs text-stone-700">
                  {c.excerpt || "(No text)"}
                </p>
              </button>
            );
          })}

          {nextCursor && (
            <div className="p-3 text-center">
              <button
                type="button"
                onClick={() => void loadList(nextCursor)}
                className="rounded border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Load more
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Transcript Pane */}
      <section
        aria-label="Transcript"
        className={`flex min-h-0 flex-col bg-stone-100 md:h-full md:overflow-hidden lg:col-span-8 ${
          props.selectedConversationId ? "flex" : "hidden lg:flex"
        }`}
      >
        {!props.selectedConversationId ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
            Select a conversation to view the transcript and reply.
          </div>
        ) : loadingDetail && !detail ? (
          <div className="p-6 text-sm text-slate-500">Loading transcript…</div>
        ) : !detail ? (
          <div className="p-6 text-sm text-red-700">{detailError || "Conversation not found."}</div>
        ) : (
          <>
            {/* Header & Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => props.onSelectConversation(null)}
                  className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 lg:hidden"
                >
                  Back
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {STATE_LABELS[detail.state]}
                    </span>
                    <span className="text-xs text-slate-400">v{detail.controlVersion}</span>
                  </div>
                  {detail.waitingReason && (
                    <p className="text-xs text-amber-800">
                      {REASON_LABELS[detail.waitingReason] ?? detail.waitingReason}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(detail.state === "bot" || detail.state === "waiting") && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleControl("take")}
                    className="border border-orange-800 bg-orange-700 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white hover:bg-orange-800 disabled:opacity-50"
                  >
                    Take over
                  </button>
                )}
                {detail.state === "human" && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleControl("return")}
                    className="border border-stone-400 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-800 hover:border-orange-600 disabled:opacity-50"
                  >
                    Return to AI
                  </button>
                )}
                {detail.state !== "closed" && !confirmClose && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setConfirmClose(true)}
                    className="border border-stone-400 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-stone-800 hover:bg-stone-100"
                  >
                    Close conversation
                  </button>
                )}
                {confirmClose && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleControl("close")}
                      className="border border-red-800 bg-red-700 px-3 py-1.5 text-xs font-semibold uppercase text-white hover:bg-red-800"
                    >
                      Confirm close
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClose(false)}
                      className="border border-stone-400 px-2.5 py-1.5 text-xs text-stone-700"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>

            {detailError && (
              <div role="alert" className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
                {detailError}
              </div>
            )}

            {/* Messages */}
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {detail.hasOlder && detail.olderBeforeSeq && (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() =>
                      void loadDetail(detail.conversationId, { beforeSeq: detail.olderBeforeSeq! })
                    }
                    className="border border-stone-400 bg-white px-3 py-1 text-xs font-semibold text-stone-700"
                  >
                    Load earlier messages
                  </button>
                </div>
              )}

              {detail.messages.map((m) => {
                const isHighlighted = props.aroundMessageId === m.id;
                if (m.role === "system") {
                  return (
                    <div key={m.id} className="flex justify-center py-0.5">
                      <div
                        className={`border px-3 py-1 text-center text-[11px] font-medium ${
                          isHighlighted
                            ? "border-amber-500 bg-amber-50 text-stone-900"
                            : "border-stone-300 bg-stone-200/70 text-stone-700"
                        }`}
                      >
                        <span>{m.body}</span>
                        <span className="ml-2 font-mono text-[10px] text-stone-500">
                          {formatLocalTime(m.createdAt, props.timezone)}
                        </span>
                      </div>
                    </div>
                  );
                }

                const isVisitor = m.role === "visitor";
                const isOwner = m.role === "owner";
                const speakerLabel = isVisitor
                  ? "Visitor"
                  : isOwner
                    ? "Shop team"
                    : "AI assistant";

                const cardClasses = isHighlighted
                  ? "border-amber-500 border-2 bg-amber-50"
                  : isVisitor
                    ? "mr-auto max-w-[82%] border border-stone-400 border-l-4 border-l-stone-800 bg-white"
                    : isOwner
                      ? "ml-auto max-w-[82%] border border-emerald-400 border-r-4 border-r-emerald-700 bg-emerald-50/70"
                      : "ml-auto max-w-[82%] border border-orange-300 border-r-4 border-r-orange-600 bg-orange-50/60";

                const badgeClasses = isVisitor
                  ? "bg-stone-800 text-white"
                  : isOwner
                    ? "bg-emerald-800 text-white"
                    : "bg-orange-700 text-white";

                return (
                  <div key={m.id} className={`p-3 ${cardClasses}`}>
                    <div className="flex items-center justify-between gap-3 text-[11px] text-stone-500">
                      <span className={`px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${badgeClasses}`}>
                        {speakerLabel}
                      </span>
                      <span className="font-mono text-[10px]">
                        {formatLocalTime(m.createdAt, props.timezone)}
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-stone-900">{m.body}</p>
                    {m.citations.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-stone-200 pt-2">
                        {m.citations.map((c) => (
                          <details key={c.unitIndex} className="text-xs text-stone-600">
                            <summary className="cursor-pointer font-semibold text-stone-800">
                              {c.title} (rev {c.revision}
                              {c.page ? `, Page ${c.page}` : ""})
                            </summary>
                            <p className="mt-1 border-l-2 border-orange-500 pl-2 text-stone-700">
                              {c.excerpt}
                            </p>
                          </details>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Reply Composer */}
            <form onSubmit={handleSendReply} className="border-t border-stone-300 bg-white p-3">
              {detail.state !== "human" && (
                <p className="mb-2 text-xs text-stone-500">
                  {detail.state === "closed"
                    ? "This conversation is closed."
                    : "Select Take over before sending a reply."}
                </p>
              )}
              <div className="flex gap-2">
                <textarea
                  rows={2}
                  disabled={detail.state !== "human" || actionBusy}
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder={detail.state === "human" ? "Write a reply as Shop team…" : "Take over to reply"}
                  className="flex-1 border border-stone-400 px-3 py-2 text-sm text-stone-900 focus:border-orange-600 focus:outline-none disabled:bg-stone-100"
                />
                <button
                  type="submit"
                  disabled={detail.state !== "human" || actionBusy || !replyDraft.trim()}
                  className="self-end border border-orange-800 bg-orange-700 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-orange-800 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
