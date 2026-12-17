"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConsoleApiError, formatLocalTime, ownerFetch } from "./api";

interface ArticleSummary {
  id: string;
  kind: "faq" | "text" | "pdf";
  version: number;
  title: string;
  status: string;
  activeRevisionNumber: number | null;
  latestRevisionNumber: number;
  latestState: string;
  warning: string | null;
  errorCode: string | null;
  updatedAt: string;
}

interface ArticleDetail {
  id: string;
  kind: "faq" | "text" | "pdf";
  version: number;
  activeRevisionId: string | null;
  retiredAt: string | null;
  revisions: Array<{
    id: string;
    number: number;
    title: string;
    question: string | null;
    body: string | null;
    pages: Array<{ pageNumber: number; text: string }> | null;
    state: string;
    warning: string | null;
    errorCode: string | null;
    createdAt: string;
    publishedAt: string | null;
  }>;
}

export function KnowledgeTab(props: {
  csrfToken: string;
  timezone: string;
  refreshSignal: number;
  onUnauthorized: () => void;
}) {
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ArticleDetail | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Form state for create or replace
  const [kind, setKind] = useState<"faq" | "text" | "pdf">("faq");
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [body, setBody] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmRetire, setConfirmRetire] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (searchText.trim()) qs.set("q", searchText.trim());
      const res = await ownerFetch<{ articles: ArticleSummary[] }>(
        `/api/owner/articles${qs.toString() ? `?${qs.toString()}` : ""}`
      );
      setArticles(res.articles);
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 401) {
        props.onUnauthorized();
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load knowledge articles.");
    } finally {
      setLoading(false);
    }
  }, [props, statusFilter, searchText]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await ownerFetch<ArticleDetail>(`/api/owner/articles/${encodeURIComponent(id)}`);
        setDetail(res);
        const targetRev = res.revisions[0];
        if (targetRev) {
          setKind(res.kind);
          setTitle(targetRev.title);
          setQuestion(targetRev.question ?? "");
          setBody(targetRev.body ?? "");
          setPdfFile(null);
        }
      } catch (err) {
        if (err instanceof ConsoleApiError && err.status === 401) {
          props.onUnauthorized();
          return;
        }
        setFormError(err instanceof Error ? err.message : "Failed to load article.");
      }
    },
    [props]
  );

  useEffect(() => {
    void loadList();
  }, [loadList, props.refreshSignal]);

  useEffect(() => {
    if (selectedId) {
      setShowCreate(false);
      setConfirmRetire(false);
      setFormError(null);
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, props.refreshSignal, loadDetail]);

  function startNew() {
    setSelectedId(null);
    setDetail(null);
    setShowCreate(true);
    setKind("faq");
    setTitle("");
    setQuestion("");
    setBody("");
    setPdfFile(null);
    setFormError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);

    try {
      if (showCreate) {
        if (kind === "pdf") {
          if (!pdfFile) {
            setFormError("Select a PDF file (up to 10 MiB, 50 pages).");
            setSubmitting(false);
            return;
          }
          const fd = new FormData();
          fd.set("title", title);
          fd.set("file", pdfFile);
          const created = await ownerFetch<{ articleId: string }>("/api/owner/articles", {
            method: "POST",
            csrfToken: props.csrfToken,
            formData: fd,
          });
          setShowCreate(false);
          setSelectedId(created.articleId);
        } else {
          const created = await ownerFetch<{ articleId: string }>("/api/owner/articles", {
            method: "POST",
            csrfToken: props.csrfToken,
            body: {
              kind,
              title,
              question: kind === "faq" ? question : undefined,
              body,
            },
          });
          setShowCreate(false);
          setSelectedId(created.articleId);
        }
      } else if (detail) {
        if (detail.kind === "pdf") {
          if (!pdfFile) {
            setFormError("Choose a replacement PDF file.");
            setSubmitting(false);
            return;
          }
          const fd = new FormData();
          fd.set("expectedVersion", String(detail.version));
          fd.set("title", title);
          fd.set("file", pdfFile);
          await ownerFetch(`/api/owner/articles/${encodeURIComponent(detail.id)}/revisions`, {
            method: "POST",
            csrfToken: props.csrfToken,
            formData: fd,
          });
        } else {
          await ownerFetch(`/api/owner/articles/${encodeURIComponent(detail.id)}/revisions`, {
            method: "POST",
            csrfToken: props.csrfToken,
            body: {
              expectedVersion: detail.version,
              title,
              question: detail.kind === "faq" ? question : undefined,
              body,
            },
          });
        }
        await loadDetail(detail.id);
      }
      await loadList();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetire() {
    if (!detail) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await ownerFetch(`/api/owner/articles/${encodeURIComponent(detail.id)}/retire`, {
        method: "POST",
        csrfToken: props.csrfToken,
        body: { expectedVersion: detail.version, confirm: true },
      });
      setConfirmRetire(false);
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Retire failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-12">
      {/* Left List */}
      <section className="border-stone-300 bg-white lg:col-span-5 lg:border-r">
        <div className="flex items-center justify-between border-b border-stone-300 p-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-stone-900">Knowledge articles</h2>
          <button
            type="button"
            onClick={startNew}
            className="border border-orange-800 bg-orange-700 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-white hover:bg-orange-800"
          >
            Add article
          </button>
        </div>

        <div className="border-b border-stone-300 p-3 space-y-2">
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filter by title…"
            className="w-full border border-stone-400 px-3 py-1.5 text-sm focus:border-orange-600 focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {(["all", "published", "indexing", "failed", "retired"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                  statusFilter === s
                    ? "border-orange-800 bg-orange-700 text-white"
                    : "border-stone-300 bg-stone-100 text-stone-700 hover:border-orange-500"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {loading && articles.length === 0 && (
          <p className="p-4 text-sm text-slate-500">Loading knowledge base…</p>
        )}
        {error && <p className="p-4 text-sm text-red-700">{error}</p>}
        {!loading && !error && articles.length === 0 && (
          <p className="p-6 text-center text-sm text-slate-500">
            No articles match this filter.
          </p>
        )}

        <div className="divide-y divide-slate-100">
          {articles.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setSelectedId(a.id)}
              className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${
                selectedId === a.id ? "bg-slate-100" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-900">{a.title}</span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium uppercase text-slate-700">
                  {a.kind}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                <span className="capitalize">
                  {a.status}
                  {a.activeRevisionNumber ? ` (rev ${a.activeRevisionNumber})` : ""}
                </span>
                <span>{formatLocalTime(a.updatedAt, props.timezone)}</span>
              </div>
              {a.errorCode && (
                <p className="mt-1 text-xs text-red-700">Latest failed: {a.errorCode}</p>
              )}
              {a.warning && <p className="mt-1 text-xs text-amber-700">{a.warning}</p>}
            </button>
          ))}
        </div>
      </section>

      {/* Right Editor / Inspector */}
      <section className="bg-stone-100 p-5 lg:col-span-7">
        {!showCreate && !detail ? (
          <div className="flex h-full items-center justify-center text-sm text-stone-500">
            Select an article to inspect or edit, or click Add article.
          </div>
        ) : (
          <div className="mx-auto max-w-2xl border border-stone-300 bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {showCreate ? "Add knowledge article" : detail?.revisions[0]?.title}
              </h3>
              {detail && !detail.retiredAt && (
                <div>
                  {!confirmRetire ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRetire(true)}
                      className="rounded-lg border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Retire article
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleRetire()}
                        className="rounded-lg bg-red-700 px-3 py-1 text-xs font-medium text-white"
                      >
                        Confirm retire
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRetire(false)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {detail?.retiredAt && (
              <p className="mt-2 rounded bg-slate-100 px-3 py-2 text-xs text-slate-700">
                Retired on {formatLocalTime(detail.retiredAt, props.timezone)}. Excluded from new answers.
              </p>
            )}

            {detail?.revisions[0]?.state === "failed" && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                Latest revision failed ({detail.revisions[0].errorCode}).
                {detail.activeRevisionId
                  ? " The previous published revision remains live. Submit a corrected replacement below."
                  : " Fix the content or upload a searchable PDF to publish."}
              </div>
            )}

            {formError && (
              <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              {showCreate && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Type</label>
                  <div className="mt-1 flex gap-2">
                    {(["faq", "text", "pdf"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKind(k)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium uppercase ${
                          kind === k
                            ? "bg-slate-900 text-white"
                            : "border border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="art-title" className="block text-xs font-medium text-slate-700">
                  Title (1–120 characters)
                </label>
                <input
                  id="art-title"
                  type="text"
                  required
                  disabled={Boolean(detail?.retiredAt)}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {(showCreate ? kind : detail?.kind) === "faq" && (
                <>
                  <div>
                    <label htmlFor="art-q" className="block text-xs font-medium text-slate-700">
                      Visitor question (1–300 characters)
                    </label>
                    <input
                      id="art-q"
                      type="text"
                      required
                      disabled={Boolean(detail?.retiredAt)}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor="art-a" className="block text-xs font-medium text-slate-700">
                      Answer (1–4,000 characters)
                    </label>
                    <textarea
                      id="art-a"
                      rows={5}
                      required
                      disabled={Boolean(detail?.retiredAt)}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                    />
                  </div>
                </>
              )}

              {(showCreate ? kind : detail?.kind) === "text" && (
                <div>
                  <label htmlFor="art-body" className="block text-xs font-medium text-slate-700">
                    Article text (1–50,000 characters)
                  </label>
                  <textarea
                    id="art-body"
                    rows={8}
                    required
                    disabled={Boolean(detail?.retiredAt)}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                  />
                </div>
              )}

              {(showCreate ? kind : detail?.kind) === "pdf" && !detail?.retiredAt && (
                <div>
                  <label htmlFor="art-pdf" className="block text-xs font-medium text-slate-700">
                    PDF file (searchable text only, max 10 MiB, max 50 pages)
                  </label>
                  <input
                    id="art-pdf"
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                    className="mt-1 block w-full text-sm text-slate-700"
                  />
                </div>
              )}

              {!detail?.retiredAt && (
                <button
                  type="submit"
                  disabled={submitting}
                  className="border border-orange-800 bg-orange-700 px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-orange-800 disabled:opacity-50"
                >
                  {submitting
                    ? "Saving…"
                    : showCreate
                      ? "Publish"
                      : detail?.revisions[0]?.state === "failed"
                        ? "Retry & publish"
                        : "Save replacement"}
                </button>
              )}
            </form>

            {detail?.revisions[0]?.pages && (
              <div className="mt-6 border-t border-slate-200 pt-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Extracted PDF pages
                </h4>
                <div className="mt-2 space-y-3">
                  {detail.revisions[0].pages.map((p) => (
                    <div key={p.pageNumber} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-semibold text-slate-700">Page {p.pageNumber}</p>
                      <p className="mt-1 whitespace-pre-wrap text-xs text-slate-700">{p.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
