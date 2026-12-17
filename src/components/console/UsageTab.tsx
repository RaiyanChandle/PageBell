"use client";

import { useCallback, useEffect, useState } from "react";
import { ConsoleApiError, newActionKey, ownerFetch } from "./api";

interface UsageSummary {
  range: { from: string; to: string; timezone: string };
  messages: { visitor: number; assistant: number; owner: number };
  modelCalls: { total: number; complete: number; incomplete: number };
  tokens: { input: number; cached: number; output: number; thought: number; total: number };
  estimatedUsdNanos: number | null;
  gaps: {
    knowledgeOpen: number;
    knowledgeResolved: number;
    serviceOpen: number;
    serviceResolved: number;
  };
}

interface GapRow {
  id: string;
  conversationId: string;
  visitorMessageId: string;
  questionText: string;
  reason: "knowledge_gap" | "service_error";
  state: "open" | "resolved";
  localDate: string;
}

function formatUsd(nanos: number | null): string {
  if (nanos === null) return "Unavailable";
  const dollars = nanos / 1_000_000_000;
  return `$${dollars.toFixed(6)}`;
}

export function UsageTab(props: {
  csrfToken: string;
  refreshSignal: number;
  onJumpToConversation: (conversationId: string, messageId: string) => void;
  onUnauthorized: () => void;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [gaps, setGaps] = useState<GapRow[]>([]);
  const [gapFilter, setGapFilter] = useState<"open" | "resolved" | "all">("open");
  const [gapQuery, setGapQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const u = await ownerFetch<UsageSummary>(
        `/api/owner/usage${qs.toString() ? `?${qs.toString()}` : ""}`
      );
      setUsage(u);
      if (!from) setFrom(u.range.from);
      if (!to) setTo(u.range.to);

      const g = await ownerFetch<{ gaps: GapRow[] }>("/api/owner/gaps/search", {
        method: "POST",
        csrfToken: props.csrfToken,
        body: {
          state: gapFilter,
          q: gapQuery.trim() || undefined,
          from: from || u.range.from,
          to: to || u.range.to,
        },
      });
      setGaps(g.gaps);
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 401) {
        props.onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load usage.");
    } finally {
      setLoading(false);
    }
  }, [props, from, to, gapFilter, gapQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, props.refreshSignal]);

  async function toggleGap(gap: GapRow) {
    const nextState = gap.state === "open" ? "resolved" : "open";
    try {
      await ownerFetch(`/api/owner/gaps/${encodeURIComponent(gap.id)}`, {
        method: "PATCH",
        csrfToken: props.csrfToken,
        idempotencyKey: newActionKey(),
        body: {
          expectedState: gap.state,
          state: nextState,
        },
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update gap.");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Usage & unanswered questions</h2>
          <p className="text-xs text-slate-500">
            Estimated USD uses configured reference rates. Free-tier allowances, taxes, discounts, or incomplete calls can differ from your provider bill.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label className="text-slate-600">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="ml-1.5 rounded border border-slate-300 px-2 py-1 text-slate-900"
            />
          </label>
          <label className="text-slate-600">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="ml-1.5 rounded border border-slate-300 px-2 py-1 text-slate-900"
            />
          </label>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {loading && !usage ? (
        <p className="text-sm text-slate-500">Loading usage summary…</p>
      ) : (
        usage && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="border border-stone-300 border-t-4 border-t-orange-600 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Messages by sender</p>
              <p className="mt-2 text-sm text-stone-900">Visitor: {usage.messages.visitor}</p>
              <p className="text-sm text-stone-900">AI assistant: {usage.messages.assistant}</p>
              <p className="text-sm text-stone-900">Shop team: {usage.messages.owner}</p>
            </div>

            <div className="border border-stone-300 border-t-4 border-t-orange-600 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Model tokens</p>
              <p className="mt-2 font-mono text-lg font-bold text-stone-900">
                {usage.tokens.total.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                In: {usage.tokens.input} (cached: {usage.tokens.cached}) · Out: {usage.tokens.output} · Think: {usage.tokens.thought}
              </p>
            </div>

            <div className="border border-stone-300 border-t-4 border-t-orange-600 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Estimated USD cost</p>
              <p className="mt-2 font-mono text-lg font-bold text-stone-900">
                {formatUsd(usage.estimatedUsdNanos)}
              </p>
              <p className="mt-1 text-xs text-stone-600">
                Calls: {usage.modelCalls.complete} complete, {usage.modelCalls.incomplete} incomplete
              </p>
            </div>

            <div className="border border-stone-300 border-t-4 border-t-orange-600 bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">Gaps in range</p>
              <p className="mt-2 text-sm text-stone-900">
                Missing knowledge: {usage.gaps.knowledgeOpen} open / {usage.gaps.knowledgeResolved} resolved
              </p>
              <p className="text-sm text-stone-900">
                Service errors: {usage.gaps.serviceOpen} open / {usage.gaps.serviceResolved} resolved
              </p>
            </div>
          </div>
        )
      )}

      {/* Unanswered Gaps List */}
      <section className="border border-stone-300 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-300 p-4">
          <div className="flex gap-1.5">
            {(["open", "resolved", "all"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setGapFilter(s)}
                className={`border px-2.5 py-1 text-xs font-semibold uppercase tracking-wide ${
                  gapFilter === s
                    ? "border-orange-800 bg-orange-700 text-white"
                    : "border-stone-300 bg-stone-100 text-stone-700 hover:border-orange-500"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={gapQuery}
            onChange={(e) => setGapQuery(e.target.value)}
            placeholder="Search unanswered questions…"
            className="w-64 border border-stone-400 px-3 py-1.5 text-xs focus:border-orange-600 focus:outline-none"
          />
        </div>

        {gaps.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">No gaps in this view.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {gaps.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{g.questionText}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {g.reason === "service_error" ? "Service interruption" : "Missing shop answer"} ·{" "}
                    {g.localDate} · <span className="capitalize">{g.state}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => props.onJumpToConversation(g.conversationId, g.visitorMessageId)}
                    className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Open transcript
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleGap(g)}
                    className="border border-orange-800 bg-orange-700 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-white hover:bg-orange-800"
                  >
                    {g.state === "open" ? "Mark resolved" : "Reopen"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
