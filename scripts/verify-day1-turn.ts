import { createSseParser } from "../src/core/sse";

const APP_ORIGIN = "http://localhost:3000";
const SHOP_ORIGIN = "http://127.0.0.1:8080";

async function main(): Promise<void> {
  // 1. Verify shop page & widget.js are served
  const shopRes = await fetch(SHOP_ORIGIN);
  if (!shopRes.ok) throw new Error(`Shop returned ${shopRes.status}`);
  const shopHtml = await shopRes.text();
  if (!shopHtml.includes('data-site="alder"')) {
    throw new Error("Shop HTML missing widget tag");
  }

  const widgetRes = await fetch(`${APP_ORIGIN}/widget.js`);
  if (!widgetRes.ok) throw new Error(`widget.js returned ${widgetRes.status}`);

  // 2. Denied origin check
  const deniedRes = await fetch(`${APP_ORIGIN}/api/widget/alder/bootstrap`, {
    method: "POST",
    headers: { Origin: "https://evil.example", "Content-Type": "application/json" },
    body: "{}",
  });
  if (deniedRes.status !== 403 || deniedRes.headers.get("access-control-allow-origin") !== null) {
    throw new Error(`Denied origin check failed: status=${deniedRes.status}`);
  }

  // 3. Approved bootstrap
  const bootRes = await fetch(`${APP_ORIGIN}/api/widget/alder/bootstrap`, {
    method: "POST",
    headers: { Origin: SHOP_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!bootRes.ok) throw new Error(`Bootstrap failed: ${bootRes.status}`);
  const boot = (await bootRes.json()) as { displayName: string; greeting: string };

  // 4. Create session
  const sessRes = await fetch(`${APP_ORIGIN}/api/widget/alder/sessions`, {
    method: "POST",
    headers: { Origin: SHOP_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  if (sessRes.status !== 201) throw new Error(`Session creation failed: ${sessRes.status}`);
  const sess = (await sessRes.json()) as { token: string; conversationId: string };

  // 5. Open SSE stream
  const abort = new AbortController();
  const eventsRes = await fetch(`${APP_ORIGIN}/api/widget/alder/events`, {
    method: "POST",
    headers: {
      Origin: SHOP_ORIGIN,
      "Content-Type": "application/json",
      Authorization: `Bearer ${sess.token}`,
    },
    body: JSON.stringify({ conversationId: sess.conversationId, after: "0" }),
    signal: abort.signal,
  });
  if (!eventsRes.ok || !eventsRes.body) {
    throw new Error(`Events stream failed: ${eventsRes.status}`);
  }

  // 6. Send question
  const actionId = crypto.randomUUID();
  const sentAt = Date.now();
  const msgRes = await fetch(`${APP_ORIGIN}/api/widget/alder/messages`, {
    method: "POST",
    headers: {
      Origin: SHOP_ORIGIN,
      "Content-Type": "application/json",
      Authorization: `Bearer ${sess.token}`,
      "Idempotency-Key": actionId,
    },
    body: JSON.stringify({
      conversationId: sess.conversationId,
      text: "How much is a flat repair?",
    }),
  });
  if (msgRes.status !== 202) throw new Error(`Send message failed: ${msgRes.status}`);

  // 7. Read SSE until answer.final
  let firstUnitMs: number | null = null;
  let finalMessage: {
    body: string;
    citations: Array<{ title: string; excerpt: string }>;
  } | null = null;
  const seenEvents: string[] = [];

  const reader = eventsRes.body.getReader();
  const timeout = setTimeout(() => abort.abort(new Error("Timed out waiting for answer.final")), 25_000);

  try {
    const parser = createSseParser((frame) => {
      if (frame.event) seenEvents.push(frame.event);
      if (!frame.data) return;
      const payload = JSON.parse(frame.data) as Record<string, unknown>;
      if (frame.event === "answer.unit" && firstUnitMs === null) {
        firstUnitMs = Date.now() - sentAt;
      }
      if (frame.event === "answer.final") {
        finalMessage = payload.message as typeof finalMessage;
        abort.abort("done");
      }
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) parser.push(value);
    }
  } catch (err) {
    if (!finalMessage) throw err;
  } finally {
    clearTimeout(timeout);
  }

  if (!finalMessage) {
    throw new Error("Did not receive answer.final");
  }
  const finalMsg = finalMessage as {
    body: string;
    citations: Array<{ title: string; excerpt: string }>;
  };
  if (!finalMsg.body.includes("$18")) {
    throw new Error(`Expected $18 in answer, got: ${finalMsg.body}`);
  }
  if (!finalMsg.citations.some((c) => c.title === "Service prices")) {
    throw new Error("Expected Service prices citation");
  }

  console.log(
    JSON.stringify({
      event: "day1.e2e.ok",
      shopDisplayName: boot.displayName,
      conversationId: sess.conversationId,
      seenEvents,
      firstUnitMs,
      totalMs: Date.now() - sentAt,
      answerBody: finalMsg.body,
      citations: finalMsg.citations.map((c) => c.title),
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
