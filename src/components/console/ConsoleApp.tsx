"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createSseParser } from "@/core/sse";
import { ConsoleApiError, ownerFetch } from "./api";
import { LoginView, type OwnerIdentity } from "./LoginView";
import { InboxTab } from "./InboxTab";
import { KnowledgeTab } from "./KnowledgeTab";
import { UsageTab } from "./UsageTab";
import { SettingsTab } from "./SettingsTab";

type TabId = "inbox" | "knowledge" | "usage" | "settings";

interface StatusData {
  ready: boolean;
  migrationVersion: string | null;
  worker: {
    fresh: boolean;
    state: string;
    safeErrorCode: string | null;
  };
  index: {
    published: number;
    indexing: number;
    failed: number;
  };
  provider: {
    lastOutcome: string | null;
  };
}

export function ConsoleApp() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [owner, setOwner] = useState<OwnerIdentity | null>(null);
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [signedOutMsg, setSignedOutMsg] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("inbox");
  const [timezone, setTimezone] = useState("America/Los_Angeles");
  const [waitingCount, setWaitingCount] = useState(0);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [aroundMessageId, setAroundMessageId] = useState<string | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [statusData, setStatusData] = useState<StatusData | null>(null);
  const [showStatus, setShowStatus] = useState(false);

  const eventCursorRef = useRef("0");

  const handleUnauthorized = useCallback((msg = "Your session expired. Please sign in again.") => {
    setOwner(null);
    setCsrfToken("");
    setSelectedConversationId(null);
    setSignedOutMsg(msg);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const res = await ownerFetch<{ owner: OwnerIdentity; csrfToken: string }>("/api/owner/session");
        if (!cancelled) {
          setOwner(res.owner);
          setCsrfToken(res.csrfToken);
        }
      } catch {
        if (!cancelled) {
          setOwner(null);
        }
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadStatus = useCallback(async () => {
    if (!owner) return;
    try {
      const s = await ownerFetch<StatusData>("/api/owner/status");
      setStatusData(s);
    } catch (err) {
      if (err instanceof ConsoleApiError && err.status === 401) {
        handleUnauthorized();
      }
    }
  }, [owner, handleUnauthorized]);

  useEffect(() => {
    if (!owner) return;
    void loadStatus();
    const timer = setInterval(() => void loadStatus(), 15_000);
    return () => clearInterval(timer);
  }, [owner, loadStatus]);

  useEffect(() => {
    if (!owner) return;
    let closed = false;
    let abort = new AbortController();
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    async function connect() {
      if (closed) return;
      abort = new AbortController();
      try {
        const res = await fetch(`/api/owner/events?after=${encodeURIComponent(eventCursorRef.current)}`, {
          credentials: "same-origin",
          signal: abort.signal,
        });
        if (res.status === 401 || res.status === 403) {
          handleUnauthorized();
          return;
        }
        if (res.status === 410) {
          eventCursorRef.current = "0";
          setRefreshSignal((n) => n + 1);
          return;
        }
        if (!res.ok || !res.body) {
          throw new Error("Stream failed");
        }

        attempt = 0;
        const reader = res.body.getReader();
        const parser = createSseParser((frame) => {
          if (frame.id) eventCursorRef.current = frame.id;
          if (frame.event === "access.revoked") {
            handleUnauthorized();
            return;
          }
          if (
            frame.event === "message.saved" ||
            frame.event === "thread.changed" ||
            frame.event === "article.changed" ||
            frame.event === "gap.changed" ||
            frame.event === "settings.changed"
          ) {
            setRefreshSignal((n) => n + 1);
          }
        });

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) parser.push(value);
        }
        parser.end();
      } catch {
        if (closed || abort.signal.aborted) return;
        const delays = [500, 1000, 2000, 4000, 8000];
        const delay = delays[Math.min(attempt, delays.length - 1)]!;
        attempt += 1;
        retryTimer = setTimeout(() => void connect(), delay);
      }
    }

    void connect();
    return () => {
      closed = true;
      abort.abort();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [owner, handleUnauthorized]);

  async function handleLogout() {
    try {
      await ownerFetch("/api/owner/logout", {
        method: "POST",
        csrfToken,
      });
    } catch {
      // clear local state regardless
    }
    setOwner(null);
    setCsrfToken("");
    setSelectedConversationId(null);
    setSignedOutMsg("You have signed out.");
  }

  if (checkingSession) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100">
        <p className="border border-stone-300 bg-white px-5 py-3 text-xs font-semibold uppercase tracking-wider text-stone-600">
          Checking session…
        </p>
      </main>
    );
  }

  if (!owner) {
    return (
      <LoginView
        signedOutMessage={signedOutMsg}
        onSuccess={(own, token) => {
          setSignedOutMsg(null);
          setOwner(own);
          setCsrfToken(token);
        }}
      />
    );
  }

  const navItems = [
    { id: "inbox", label: "Inbox", badge: waitingCount > 0 ? waitingCount : null },
    { id: "knowledge", label: "Knowledge", badge: null },
    { id: "usage", label: "Usage", badge: null },
    { id: "settings", label: "Settings", badge: null },
  ] as const;

  return (
    <div className="flex min-h-screen flex-col bg-stone-100 text-stone-900 md:h-screen md:flex-row md:overflow-hidden">
      {/* Left Sidebar (Boxy & Orange, locked to viewport on md+) */}
      <aside className="flex w-full shrink-0 flex-col justify-between border-b border-stone-300 bg-white md:h-full md:w-60 md:border-b-0 md:border-r">
        <div>
          <div className="flex items-center justify-between border-b border-stone-300 px-4 py-4">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-3.5 bg-orange-600" aria-hidden="true" />
              <span className="text-sm font-bold uppercase tracking-wider text-stone-900">
                PageBell
              </span>
            </div>
            <span className="border border-orange-300 bg-orange-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-orange-800">
              v1.0
            </span>
          </div>

          <nav aria-label="Console navigation" className="flex flex-row overflow-x-auto md:flex-col md:p-2 md:space-y-1">
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex flex-1 items-center justify-between border-b-2 px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide transition-colors md:flex-none md:border-b-0 md:border-l-4 ${
                    active
                      ? "border-orange-600 bg-orange-50 text-orange-900"
                      : "border-transparent text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge !== null && (
                    <span className="ml-2 bg-orange-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Status & Account */}
        <div className="border-t border-stone-300 bg-stone-50 p-3 space-y-2.5">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowStatus((v) => !v)}
              className={`flex w-full items-center justify-between border px-2.5 py-1.5 text-xs font-semibold ${
                statusData?.ready
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                  : "border-amber-300 bg-amber-50 text-amber-900"
              }`}
            >
              <span>{statusData?.ready ? "Service ready" : "Service degraded"}</span>
              <span className="font-mono text-[10px]">{showStatus ? "▲" : "▼"}</span>
            </button>

            {showStatus && statusData && (
              <div className="mt-2 border border-stone-300 bg-white p-3 text-xs shadow-sm">
                <p className="font-semibold uppercase tracking-wider text-stone-900">System status</p>
                <dl className="mt-2 space-y-1 text-stone-600">
                  <div className="flex justify-between">
                    <dt>Schema</dt>
                    <dd className="font-mono">{statusData.migrationVersion ?? "unknown"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Worker</dt>
                    <dd className="font-mono">{statusData.worker.fresh ? statusData.worker.state : "stale"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Index</dt>
                    <dd className="font-mono">
                      {statusData.index.published} pub / {statusData.index.indexing} idx
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Last AI</dt>
                    <dd className="font-mono">{statusData.provider.lastOutcome ?? "none"}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium text-stone-600" title={owner.email}>
              {owner.email}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="shrink-0 border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-stone-800 hover:border-orange-600 hover:text-orange-800"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 md:h-full md:overflow-y-auto">
        {activeTab === "inbox" && (
          <InboxTab
            csrfToken={csrfToken}
            timezone={timezone}
            selectedConversationId={selectedConversationId}
            aroundMessageId={aroundMessageId}
            refreshSignal={refreshSignal}
            onSelectConversation={(id, msgId) => {
              setSelectedConversationId(id);
              setAroundMessageId(msgId ?? null);
            }}
            onCountsChange={setWaitingCount}
            onUnauthorized={() => handleUnauthorized()}
          />
        )}

        {activeTab === "knowledge" && (
          <KnowledgeTab
            csrfToken={csrfToken}
            timezone={timezone}
            refreshSignal={refreshSignal}
            onUnauthorized={() => handleUnauthorized()}
          />
        )}

        {activeTab === "usage" && (
          <UsageTab
            csrfToken={csrfToken}
            refreshSignal={refreshSignal}
            onJumpToConversation={(convId, msgId) => {
              setSelectedConversationId(convId);
              setAroundMessageId(msgId);
              setActiveTab("inbox");
            }}
            onUnauthorized={() => handleUnauthorized()}
          />
        )}

        {activeTab === "settings" && (
          <SettingsTab
            csrfToken={csrfToken}
            onTimezoneChange={setTimezone}
            onUnauthorized={() => handleUnauthorized()}
          />
        )}
      </main>
    </div>
  );
}
