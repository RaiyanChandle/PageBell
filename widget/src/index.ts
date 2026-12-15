import { createSseParser } from "../../src/core/sse";

interface BootstrapConfig {
  displayName: string;
  greeting: string;
  color: string;
  position: "left" | "right";
  settingsVersion: number;
  disclosureText: string;
}

interface Citation {
  unitIndex: number;
  title: string;
  revision: number;
  page: number | null;
  excerpt: string;
}

interface WidgetMessage {
  id: string;
  seq: number;
  role: "visitor" | "assistant" | "owner" | "system";
  kind: "text" | "answer" | "unknown" | "notice";
  status: "partial" | "complete" | "interrupted";
  body: string;
  clientActionId?: string | null;
  citations: Citation[];
}

declare global {
  interface Window {
    __pagebellMounted?: Record<string, boolean>;
  }
}

function getStorageKey(apiOrigin: string, siteKey: string): string {
  return `pagebell:${apiOrigin}:${siteKey}:${window.location.origin}`;
}

function createUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

(function initPageBellWidget() {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script) return;

  const siteKey = script.dataset.site?.trim();
  if (!siteKey) return;

  let apiOrigin: string;
  try {
    apiOrigin = new URL(script.src, window.location.href).origin;
  } catch {
    return;
  }

  const mountKey = `${apiOrigin}::${siteKey}`;
  window.__pagebellMounted = window.__pagebellMounted || {};
  if (window.__pagebellMounted[mountKey]) {
    return;
  }
  window.__pagebellMounted[mountKey] = true;

  const memoryFallback = new Map<string, string>();
  function readSession(): { token: string; conversationId: string } | null {
    const key = getStorageKey(apiOrigin, siteKey!);
    try {
      const raw = window.sessionStorage.getItem(key) ?? memoryFallback.get(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { token?: string; conversationId?: string };
      if (parsed.token && parsed.conversationId) {
        return { token: parsed.token, conversationId: parsed.conversationId };
      }
      return null;
    } catch {
      const raw = memoryFallback.get(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { token?: string; conversationId?: string };
      return parsed.token && parsed.conversationId
        ? { token: parsed.token, conversationId: parsed.conversationId }
        : null;
    }
  }

  function writeSession(val: { token: string; conversationId: string } | null) {
    const key = getStorageKey(apiOrigin, siteKey!);
    if (!val) {
      memoryFallback.delete(key);
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // ignore
      }
      return;
    }
    const serialized = JSON.stringify(val);
    memoryFallback.set(key, serialized);
    try {
      window.sessionStorage.setItem(key, serialized);
    } catch {
      // ignore
    }
  }

  async function postJson<T>(
    path: string,
    body: unknown,
    token?: string,
    extraHeaders?: Record<string, string>
  ): Promise<{ ok: boolean; status: number; data: T | null; retryAfter: string | null }> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch(`${apiOrigin}/api/widget/${encodeURIComponent(siteKey!)}${path}`, {
      method: "POST",
      credentials: "omit",
      headers,
      body: JSON.stringify(body),
    });
    let data: T | null = null;
    try {
      data = (await res.json()) as T;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, retryAfter: res.headers.get("retry-after") };
  }

  async function boot() {
    let config: BootstrapConfig | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await postJson<BootstrapConfig>("/bootstrap", {});
        if (res.ok && res.data) {
          config = res.data;
          break;
        }
        if (res.status === 403 || res.status === 404) return;
      } catch {
        if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
      }
    }
    if (!config) return;

    const host = document.createElement("div");
    host.setAttribute("data-pagebell-host", siteKey!);
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    const isLeft = config.position === "left";
    style.textContent = `
      :host {
        all: initial;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #0f172a;
      }
      *, *::before, *::after { box-sizing: border-box; }
      .launcher {
        position: fixed;
        bottom: max(16px, env(safe-area-inset-bottom));
        ${isLeft ? "left: 16px;" : "right: 16px;"}
        z-index: 2147483000;
        min-width: 44px;
        min-height: 44px;
        padding: 0 18px;
        border-radius: 9999px;
        border: 2px solid transparent;
        background: ${config.color};
        color: #ffffff;
        font: 600 14px/1 system-ui, sans-serif;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
      .badge {
        display: none;
        width: 8px;
        height: 8px;
        border-radius: 9999px;
        background: #fbbf24;
      }
      .badge.visible { display: inline-block; }
      button:focus-visible, textarea:focus-visible {
        outline: 2px solid #0f172a;
        outline-offset: 2px;
      }
      .panel {
        position: fixed;
        bottom: calc(70px + env(safe-area-inset-bottom));
        ${isLeft ? "left: 16px;" : "right: 16px;"}
        z-index: 2147483001;
        width: min(380px, calc(100vw - 24px));
        height: min(560px, calc(100dvh - 96px));
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22);
        display: none;
        flex-direction: column;
        overflow: hidden;
      }
      .panel.open { display: flex; }
      @media (max-width: 480px) {
        .panel {
          inset: 0;
          width: 100vw;
          height: 100dvh;
          border-radius: 0;
          border: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        * { transition: none !important; animation: none !important; }
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 12px 14px;
        background: ${config.color};
        color: #ffffff;
      }
      .title { margin: 0; font-size: 15px; font-weight: 600; flex: 1; }
      .handover-btn {
        min-height: 36px;
        padding: 0 10px;
        border: 1px solid rgba(255,255,255,0.4);
        border-radius: 8px;
        background: rgba(255,255,255,0.14);
        color: #ffffff;
        font: 500 12px/1 system-ui, sans-serif;
        cursor: pointer;
      }
      .handover-btn:disabled { opacity: 0.7; cursor: default; }
      .close-btn {
        min-width: 36px;
        min-height: 36px;
        border: none;
        border-radius: 8px;
        background: rgba(255,255,255,0.16);
        color: #ffffff;
        font-size: 18px;
        cursor: pointer;
      }
      .log {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #f8fafc;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .disclosure {
        font-size: 12px;
        line-height: 1.45;
        color: #334155;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px 10px;
      }
      .older-btn, .new-msg-btn, .action-btn {
        align-self: center;
        min-height: 36px;
        padding: 4px 12px;
        border-radius: 8px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #0f172a;
        font: 500 12px/1.2 system-ui, sans-serif;
        cursor: pointer;
      }
      .msg {
        max-width: 88%;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: 14px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .msg.visitor {
        align-self: flex-end;
        background: ${config.color};
        color: #ffffff;
      }
      .msg.assistant {
        align-self: flex-start;
        background: #ffffff;
        color: #0f172a;
        border: 1px solid #e2e8f0;
      }
      .speaker {
        display: block;
        font-size: 11px;
        font-weight: 600;
        color: #475569;
        margin-bottom: 4px;
      }
      .sources {
        margin-top: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .source-btn {
        align-self: flex-start;
        min-height: 32px;
        background: #f1f5f9;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 12px;
        color: #0f172a;
        cursor: pointer;
      }
      .excerpt {
        font-size: 12px;
        color: #334155;
        background: #f8fafc;
        border-left: 2px solid ${config.color};
        padding: 6px 8px;
      }
      .status-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 4px 12px;
        font-size: 12px;
        color: #334155;
        background: #ffffff;
        border-top: 1px solid #f1f5f9;
        min-height: 24px;
      }
      .composer {
        display: flex;
        gap: 8px;
        padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
        border-top: 1px solid #e2e8f0;
        background: #ffffff;
      }
      .input {
        flex: 1;
        min-height: 40px;
        max-height: 100px;
        resize: none;
        border: 1px solid #94a3b8;
        border-radius: 8px;
        padding: 8px 10px;
        font: 14px/1.4 system-ui, sans-serif;
        color: #0f172a;
      }
      .send-btn {
        min-height: 40px;
        padding: 0 14px;
        border: none;
        border-radius: 8px;
        background: ${config.color};
        color: #ffffff;
        font: 600 14px/1 system-ui, sans-serif;
        cursor: pointer;
      }
      .send-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    `;

    const launcher = document.createElement("button");
    launcher.type = "button";
    launcher.className = "launcher";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-label", `Open chat with ${config.displayName}`);
    const launcherText = document.createElement("span");
    launcherText.textContent = "Chat";
    const unreadBadge = document.createElement("span");
    unreadBadge.className = "badge";
    unreadBadge.setAttribute("aria-hidden", "true");
    launcher.append(launcherText, unreadBadge);

    const panel = document.createElement("div");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "pb-title");

    const header = document.createElement("div");
    header.className = "header";
    const title = document.createElement("h2");
    title.id = "pb-title";
    title.className = "title";
    title.textContent = config.displayName;

    const handoverBtn = document.createElement("button");
    handoverBtn.type = "button";
    handoverBtn.className = "handover-btn";
    handoverBtn.textContent = "Talk to a person";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "close-btn";
    closeBtn.setAttribute("aria-label", "Close chat");
    closeBtn.textContent = "×";
    header.append(title, handoverBtn, closeBtn);

    const log = document.createElement("div");
    log.className = "log";
    log.setAttribute("role", "log");

    // Dedicated polite live region for finalized messages only (V02)
    const liveRegion = document.createElement("div");
    liveRegion.className = "sr-only";
    liveRegion.setAttribute("aria-live", "polite");

    const statusBar = document.createElement("div");
    statusBar.className = "status-bar";
    const statusText = document.createElement("span");
    const statusAction = document.createElement("button");
    statusAction.type = "button";
    statusAction.className = "action-btn";
    statusAction.style.display = "none";
    statusBar.append(statusText, statusAction);

    const composer = document.createElement("form");
    composer.className = "composer";
    const input = document.createElement("textarea");
    input.className = "input";
    input.rows = 1;
    input.placeholder = "Ask a question…";
    input.setAttribute("aria-label", "Message");
    const sendBtn = document.createElement("button");
    sendBtn.type = "submit";
    sendBtn.className = "send-btn";
    sendBtn.textContent = "Send";
    sendBtn.disabled = true;
    composer.append(input, sendBtn);

    panel.append(header, log, liveRegion, statusBar, composer);
    shadow.append(style, launcher, panel);
    document.body.appendChild(host);

    let isOpen = false;
    let threadState: "bot" | "waiting" | "human" | "closed" = "bot";
    let humanRequestedAt: string | null = null;
    let sessionExpired = false;
    let messages: WidgetMessage[] = [];
    let hasOlder = false;
    let olderBeforeSeq: number | null = null;
    let eventCursor = "0";
    let streamAbort: AbortController | null = null;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isComposing = false;
    let pendingRetry: { text: string; actionId: string } | null = null;
    const announcedIds = new Set<string>();

    function announceFinal(msg: WidgetMessage) {
      if (msg.status !== "complete" || announcedIds.has(msg.id)) return;
      announcedIds.add(msg.id);
      if (msg.role !== "visitor") {
        liveRegion.textContent = `${msg.role === "owner" ? "Shop team" : "AI assistant"}: ${msg.body}`;
      }
    }

    function syncControls() {
      if (sessionExpired) {
        statusText.textContent = "This session has expired. Start a new chat to continue.";
        statusAction.textContent = "Start new chat";
        statusAction.style.display = "inline-block";
        handoverBtn.disabled = true;
        input.disabled = true;
        sendBtn.disabled = true;
        return;
      }

      input.disabled = threadState === "closed";
      if (threadState === "closed") {
        statusText.textContent = "This conversation has ended.";
        statusAction.textContent = "Start new chat";
        statusAction.style.display = "inline-block";
        handoverBtn.disabled = true;
      } else if (threadState === "waiting") {
        statusText.textContent =
          "Your request is in the team’s inbox (AI paused). You can add details here.";
        statusAction.style.display = "none";
        if (humanRequestedAt) {
          handoverBtn.textContent = "Request sent";
          handoverBtn.disabled = true;
        } else {
          handoverBtn.textContent = "Talk to a person";
          handoverBtn.disabled = false;
        }
      } else if (threadState === "human") {
        statusText.textContent = "A team member has joined.";
        statusAction.style.display = "none";
        handoverBtn.textContent = "Shop team active";
        handoverBtn.disabled = true;
      } else {
        if (!pendingRetry) {
          statusText.textContent = "";
          statusAction.style.display = "none";
        }
        handoverBtn.textContent = "Talk to a person";
        handoverBtn.disabled = false;
      }
    }

    function renderMessages(preserveScroll = false) {
      const prevBottom = log.scrollHeight - log.scrollTop;
      const nearBottom = prevBottom - log.clientHeight < 48;

      log.replaceChildren();

      const disclosure = document.createElement("div");
      disclosure.className = "disclosure";
      disclosure.textContent = config!.disclosureText;
      log.appendChild(disclosure);

      if (hasOlder && olderBeforeSeq !== null) {
        const olderBtn = document.createElement("button");
        olderBtn.type = "button";
        olderBtn.className = "older-btn";
        olderBtn.textContent = "Load earlier messages";
        olderBtn.addEventListener("click", () => {
          void loadOlder();
        });
        log.appendChild(olderBtn);
      }

      const greetingEl = document.createElement("div");
      greetingEl.className = "msg assistant";
      const gSpeaker = document.createElement("span");
      gSpeaker.className = "speaker";
      gSpeaker.textContent = "AI assistant";
      const gBody = document.createElement("span");
      gBody.textContent = config!.greeting;
      greetingEl.append(gSpeaker, gBody);
      log.appendChild(greetingEl);

      for (const m of messages) {
        const bubble = document.createElement("div");
        bubble.className = `msg ${m.role === "visitor" ? "visitor" : "assistant"}`;
        if (m.role !== "visitor") {
          const sp = document.createElement("span");
          sp.className = "speaker";
          sp.textContent = m.role === "owner" ? "Shop team" : "AI assistant";
          bubble.appendChild(sp);
        }
        const bodySpan = document.createElement("span");
        bodySpan.textContent = m.body;
        bubble.appendChild(bodySpan);

        if (m.citations && m.citations.length > 0) {
          const sourcesDiv = document.createElement("div");
          sourcesDiv.className = "sources";
          const seen = new Set<string>();
          for (const cit of m.citations) {
            const label = cit.page
              ? `${cit.title} · Page ${cit.page}`
              : `Source · ${cit.title}`;
            const key = `${label}::${cit.excerpt}`;
            if (seen.has(key)) continue;
            seen.add(key);

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "source-btn";
            btn.textContent = label;
            btn.setAttribute("aria-expanded", "false");

            const excerptEl = document.createElement("div");
            excerptEl.className = "excerpt";
            excerptEl.textContent = cit.excerpt;
            excerptEl.style.display = "none";

            btn.addEventListener("click", () => {
              const expanded = excerptEl.style.display !== "none";
              excerptEl.style.display = expanded ? "none" : "block";
              btn.setAttribute("aria-expanded", expanded ? "false" : "true");
            });

            sourcesDiv.append(btn, excerptEl);
          }
          bubble.appendChild(sourcesDiv);
        }

        log.appendChild(bubble);
      }

      if (preserveScroll) {
        log.scrollTop = log.scrollHeight - prevBottom;
      } else if (nearBottom) {
        log.scrollTop = log.scrollHeight;
      }
    }

    function upsertMessage(incoming: WidgetMessage) {
      const idx = messages.findIndex(
        (m) =>
          m.id === incoming.id ||
          (incoming.clientActionId && m.clientActionId === incoming.clientActionId)
      );
      if (idx >= 0) {
        messages[idx] = incoming;
      } else {
        messages.push(incoming);
        messages.sort((a, b) => a.seq - b.seq);
      }
    }

    async function loadOlder() {
      const sess = readSession();
      if (!sess || olderBeforeSeq === null) return;
      const res = await postJson<{
        messages: WidgetMessage[];
        hasOlder: boolean;
        olderBeforeSeq: number | null;
      }>("/history", { conversationId: sess.conversationId, beforeSeq: olderBeforeSeq }, sess.token);
      if (res.ok && res.data) {
        for (const m of res.data.messages) {
          upsertMessage(m);
        }
        hasOlder = res.data.hasOlder;
        olderBeforeSeq = res.data.olderBeforeSeq;
        renderMessages(true);
      }
    }

    function scheduleReconnect() {
      if (reconnectTimer || sessionExpired) return;
      const delays = [500, 1000, 2000, 4000, 8000];
      const base = delays[Math.min(reconnectAttempt, delays.length - 1)]!;
      const jitter = Math.round(base * (0.8 + Math.random() * 0.4));
      reconnectAttempt += 1;
      statusText.textContent = "Reconnecting…";
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void refreshAndReconnect();
      }, jitter);
    }

    async function refreshAndReconnect() {
      const sess = readSession();
      if (!sess) return;
      const snap = await postJson<{
        state: typeof threadState;
        humanRequestedAt: string | null;
        messages: WidgetMessage[];
        hasOlder: boolean;
        olderBeforeSeq: number | null;
        eventCursor: string;
      }>("/snapshot", { conversationId: sess.conversationId }, sess.token);

      if (snap.status === 401 || snap.status === 403 || snap.status === 404) {
        writeSession(null);
        sessionExpired = true;
        messages = [];
        syncControls();
        renderMessages();
        return;
      }
      if (snap.ok && snap.data) {
        threadState = snap.data.state;
        humanRequestedAt = snap.data.humanRequestedAt;
        hasOlder = snap.data.hasOlder;
        olderBeforeSeq = snap.data.olderBeforeSeq;
        eventCursor = snap.data.eventCursor;
        for (const m of snap.data.messages) {
          upsertMessage(m);
          announcedIds.add(m.id);
        }
        syncControls();
        renderMessages();
        void startEventStream(sess.token, sess.conversationId);
      } else {
        scheduleReconnect();
      }
    }

    async function startEventStream(token: string, conversationId: string) {
      if (streamAbort) streamAbort.abort();
      streamAbort = new AbortController();

      try {
        const res = await fetch(
          `${apiOrigin}/api/widget/${encodeURIComponent(siteKey!)}/events`,
          {
            method: "POST",
            credentials: "omit",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ conversationId, after: eventCursor }),
            signal: streamAbort.signal,
          }
        );

        if (res.status === 410) {
          await refreshAndReconnect();
          return;
        }
        if (res.status === 401 || res.status === 403) {
          writeSession(null);
          sessionExpired = true;
          messages = [];
          syncControls();
          renderMessages();
          return;
        }
        if (!res.ok || !res.body) {
          scheduleReconnect();
          return;
        }

        reconnectAttempt = 0;
        syncControls();
        const reader = res.body.getReader();
        const parser = createSseParser((frame) => {
          if (frame.id) {
            eventCursor = frame.id;
          }
          if (!frame.data) return;
          const data = JSON.parse(frame.data) as Record<string, unknown>;

          if (frame.event === "message.saved") {
            const msg = data.message as WidgetMessage;
            upsertMessage(msg);
            announceFinal(msg);
            if (!isOpen && msg.role !== "visitor") unreadBadge.classList.add("visible");
            renderMessages();
          } else if (frame.event === "answer.unit") {
            statusText.textContent = "";
            const messageId = data.messageId as string;
            const seq = data.seq as number;
            const text = data.text as string;
            const unitIndex = data.unitIndex as number;
            const src = data.source as Citation;
            const existing = messages.find((m) => m.id === messageId);
            if (!existing) {
              upsertMessage({
                id: messageId,
                seq,
                role: "assistant",
                kind: "answer",
                status: "partial",
                body: text,
                citations: [{ ...src, unitIndex }],
              });
            } else {
              existing.body = existing.body ? `${existing.body}\n\n${text}` : text;
              existing.citations.push({ ...src, unitIndex });
            }
            renderMessages();
          } else if (frame.event === "answer.final") {
            const msg = data.message as WidgetMessage;
            upsertMessage(msg);
            announceFinal(msg);
            if (!isOpen) unreadBadge.classList.add("visible");
            if (msg.kind === "unknown" || msg.kind === "notice") {
              threadState = "waiting";
            }
            syncControls();
            renderMessages();
          } else if (frame.event === "thread.changed") {
            const nextState = data.state as typeof threadState | undefined;
            if (nextState) threadState = nextState;
            if ("humanRequestedAt" in data) {
              humanRequestedAt = (data.humanRequestedAt as string | null) ?? null;
            }
            syncControls();
          } else if (frame.event === "answer.withdrawn") {
            const messageId = data.messageId as string;
            messages = messages.filter((m) => m.id !== messageId);
            renderMessages();
          } else if (frame.event === "access.revoked") {
            writeSession(null);
            sessionExpired = true;
            messages = [];
            syncControls();
            renderMessages();
          }
        });

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) parser.push(value);
        }
        parser.end();
        if (!streamAbort.signal.aborted && !sessionExpired) {
          scheduleReconnect();
        }
      } catch {
        if (!streamAbort?.signal.aborted && !sessionExpired) {
          scheduleReconnect();
        }
      }
    }

    async function ensureSessionAndConnect() {
      sessionExpired = false;
      let sess = readSession();
      if (!sess) {
        const created = await postJson<{ token: string; conversationId: string }>("/sessions", {});
        if (!created.ok || !created.data) {
          statusText.textContent = "Unable to start chat right now.";
          return null;
        }
        sess = { token: created.data.token, conversationId: created.data.conversationId };
        writeSession(sess);
      }

      const snap = await postJson<{
        state: typeof threadState;
        humanRequestedAt: string | null;
        messages: WidgetMessage[];
        hasOlder: boolean;
        olderBeforeSeq: number | null;
        eventCursor: string;
      }>("/snapshot", { conversationId: sess.conversationId }, sess.token);

      if (snap.status === 401 || snap.status === 404) {
        writeSession(null);
        const recreated = await postJson<{ token: string; conversationId: string }>("/sessions", {});
        if (!recreated.ok || !recreated.data) return null;
        sess = { token: recreated.data.token, conversationId: recreated.data.conversationId };
        writeSession(sess);
        threadState = "bot";
        humanRequestedAt = null;
        messages = [];
        hasOlder = false;
        olderBeforeSeq = null;
        eventCursor = "0";
      } else if (snap.ok && snap.data) {
        threadState = snap.data.state;
        humanRequestedAt = snap.data.humanRequestedAt;
        messages = snap.data.messages;
        for (const m of messages) announcedIds.add(m.id);
        hasOlder = snap.data.hasOlder;
        olderBeforeSeq = snap.data.olderBeforeSeq;
        eventCursor = snap.data.eventCursor;
      }

      syncControls();
      renderMessages();
      void startEventStream(sess.token, sess.conversationId);
      return sess;
    }

    async function sendMessageWithAction(text: string, actionId: string) {
      const sess = readSession() ?? (await ensureSessionAndConnect());
      if (!sess) return;

      if (threadState === "bot") {
        statusText.textContent = "Checking the shop’s information…";
      }

      try {
        const res = await postJson<{ state?: typeof threadState }>(
          "/messages",
          { conversationId: sess.conversationId, text },
          sess.token,
          { "Idempotency-Key": actionId }
        );

        if (res.ok) {
          pendingRetry = null;
          if (res.data?.state) {
            threadState = res.data.state;
          }
          syncControls();
          return;
        }

        if (res.status === 429) {
          const secs = res.retryAfter || "a few";
          statusText.textContent = `You can send another message in ${secs} seconds.`;
          input.value = text;
          sendBtn.disabled = false;
          return;
        }

        if (res.status === 401) {
          writeSession(null);
          sessionExpired = true;
          syncControls();
          return;
        }

        pendingRetry = { text, actionId };
        statusText.textContent = "Could not send message.";
        statusAction.textContent = "Try again";
        statusAction.style.display = "inline-block";
      } catch {
        pendingRetry = { text, actionId };
        statusText.textContent = "Connection lost while sending.";
        statusAction.textContent = "Try again";
        statusAction.style.display = "inline-block";
      }
    }

    statusAction.addEventListener("click", async () => {
      if (sessionExpired || threadState === "closed") {
        const sess = readSession();
        if (threadState === "closed" && sess) {
          const restarted = await postJson<{ conversationId: string }>(
            "/restart",
            { conversationId: sess.conversationId },
            sess.token,
            { "Idempotency-Key": createUuid() }
          );
          if (restarted.ok && restarted.data) {
            writeSession({ token: sess.token, conversationId: restarted.data.conversationId });
            threadState = "bot";
            humanRequestedAt = null;
            messages = [];
            eventCursor = "0";
            syncControls();
            renderMessages();
            void startEventStream(sess.token, restarted.data.conversationId);
            return;
          }
        }
        writeSession(null);
        await ensureSessionAndConnect();
        return;
      }

      if (pendingRetry) {
        const retry = pendingRetry;
        statusAction.style.display = "none";
        await sendMessageWithAction(retry.text, retry.actionId);
      }
    });

    handoverBtn.addEventListener("click", async () => {
      const sess = readSession() ?? (await ensureSessionAndConnect());
      if (!sess) return;
      handoverBtn.disabled = true;
      const res = await postJson<{
        state: "waiting";
        humanRequestedAt: string;
      }>(
        "/handover",
        { conversationId: sess.conversationId },
        sess.token,
        { "Idempotency-Key": createUuid() }
      );
      if (res.ok && res.data) {
        threadState = res.data.state;
        humanRequestedAt = res.data.humanRequestedAt;
      }
      syncControls();
    });

    function openPanel() {
      isOpen = true;
      unreadBadge.classList.remove("visible");
      panel.classList.add("open");
      launcher.setAttribute("aria-expanded", "true");
      renderMessages();
      input.focus();
      void ensureSessionAndConnect();
    }

    function closePanel() {
      isOpen = false;
      panel.classList.remove("open");
      launcher.setAttribute("aria-expanded", "false");
      launcher.focus();
    }

    launcher.addEventListener("click", () => {
      if (isOpen) closePanel();
      else openPanel();
    });
    closeBtn.addEventListener("click", closePanel);

    panel.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePanel();
        return;
      }
      if (e.key === "Tab") {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = shadow.activeElement as HTMLElement | null;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    input.addEventListener("compositionstart", () => {
      isComposing = true;
    });
    input.addEventListener("compositionend", () => {
      isComposing = false;
    });
    input.addEventListener("input", () => {
      const trimmed = input.value.trim();
      sendBtn.disabled = trimmed.length === 0 || [...trimmed].length > 2000;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !isComposing) {
        e.preventDefault();
        if (!sendBtn.disabled) {
          composer.requestSubmit();
        }
      }
    });

    composer.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      sendBtn.disabled = true;
      await sendMessageWithAction(text, createUuid());
    });

    window.addEventListener("pagehide", () => {
      if (streamAbort) streamAbort.abort();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    });
  }

  void boot();
})();
