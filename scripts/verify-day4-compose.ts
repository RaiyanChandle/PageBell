import "dotenv/config";
import { createSseParser } from "../src/core/sse";

const APP_ORIGIN = "http://localhost:3000";
const SHOP_ORIGIN = "http://127.0.0.1:8080";
const EXTRA_ORIGIN = "http://127.0.0.1:8081";

async function main() {
  // 1. Verify health
  const readyRes = await fetch(`${APP_ORIGIN}/health/ready`);
  if (!readyRes.ok) throw new Error(`/health/ready returned ${readyRes.status}`);

  // 2. Extra origin initially denied
  const deniedExtra = await fetch(`${APP_ORIGIN}/api/widget/alder/bootstrap`, {
    method: "POST",
    headers: { Origin: EXTRA_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  if (deniedExtra.status !== 403) {
    throw new Error(`Expected 403 for unapproved extra origin, got ${deniedExtra.status}`);
  }

  // 3. Owner login
  const loginRes = await fetch(`${APP_ORIGIN}/api/owner/login`, {
    method: "POST",
    headers: { Origin: APP_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: process.env.OWNER_EMAIL,
      password: process.env.OWNER_PASSWORD,
    }),
  });
  if (!loginRes.ok) throw new Error(`Owner login failed: ${loginRes.status}`);
  const cookie = loginRes.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("Missing owner session cookie");
  const loginData = (await loginRes.json()) as { csrfToken: string };

  // 4. Add extra origin in Settings, verify 200, then revoke and verify 403
  const getSetRes = await fetch(`${APP_ORIGIN}/api/owner/settings`, {
    headers: { Cookie: cookie },
  });
  const settings = (await getSetRes.json()) as {
    displayName: string;
    greeting: string;
    color: string;
    position: "left" | "right";
    timezone: string;
    settingsVersion: number;
    origins: Array<{ origin: string }>;
  };

  const addRes = await fetch(`${APP_ORIGIN}/api/owner/settings`, {
    method: "PUT",
    headers: {
      Origin: APP_ORIGIN,
      Cookie: cookie,
      "X-CSRF-Token": loginData.csrfToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedVersion: settings.settingsVersion,
      displayName: settings.displayName,
      greeting: settings.greeting,
      color: settings.color,
      position: settings.position,
      timezone: settings.timezone,
      origins: [...new Set([...settings.origins.map((o) => o.origin), EXTRA_ORIGIN])],
    }),
  });
  if (!addRes.ok) throw new Error(`Add extra origin failed: ${addRes.status}`);
  const addedSettings = (await addRes.json()) as { settingsVersion: number };

  const okExtra = await fetch(`${APP_ORIGIN}/api/widget/alder/bootstrap`, {
    method: "POST",
    headers: { Origin: EXTRA_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  if (okExtra.status !== 200) throw new Error(`Expected 200 for approved extra origin, got ${okExtra.status}`);

  // Revoke extra origin
  const revRes = await fetch(`${APP_ORIGIN}/api/owner/settings`, {
    method: "PUT",
    headers: {
      Origin: APP_ORIGIN,
      Cookie: cookie,
      "X-CSRF-Token": loginData.csrfToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      expectedVersion: addedSettings.settingsVersion,
      displayName: settings.displayName,
      greeting: settings.greeting,
      color: settings.color,
      position: settings.position,
      timezone: settings.timezone,
      origins: [SHOP_ORIGIN],
    }),
  });
  if (!revRes.ok) throw new Error(`Revoke extra origin failed: ${revRes.status}`);

  const deniedAfterRevoke = await fetch(`${APP_ORIGIN}/api/widget/alder/bootstrap`, {
    method: "POST",
    headers: { Origin: EXTRA_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  if (deniedAfterRevoke.status !== 403) {
    throw new Error(`Expected 403 after revoking extra origin, got ${deniedAfterRevoke.status}`);
  }

  // 5. Measure 10 connected owner replies over live SSE (V09 <= 2000 ms)
  const sessRes = await fetch(`${APP_ORIGIN}/api/widget/alder/sessions`, {
    method: "POST",
    headers: { Origin: SHOP_ORIGIN, "Content-Type": "application/json" },
    body: "{}",
  });
  const sess = (await sessRes.json()) as { token: string; conversationId: string };

  // Owner takes over
  const takeRes = await fetch(`${APP_ORIGIN}/api/owner/conversations/${sess.conversationId}/control`, {
    method: "POST",
    headers: {
      Origin: APP_ORIGIN,
      Cookie: cookie,
      "X-CSRF-Token": loginData.csrfToken,
      "Idempotency-Key": crypto.randomUUID(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "take", expectedControlVersion: 1 }),
  });
  if (!takeRes.ok) throw new Error(`Takeover failed: ${takeRes.status}`);

  const abort = new AbortController();
  const streamRes = await fetch(`${APP_ORIGIN}/api/widget/alder/events`, {
    method: "POST",
    headers: {
      Origin: SHOP_ORIGIN,
      Authorization: `Bearer ${sess.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ conversationId: sess.conversationId, after: "0" }),
    signal: abort.signal,
  });
  if (!streamRes.ok || !streamRes.body) throw new Error("Failed to open visitor SSE");

  const pendingResolvers = new Map<string, () => void>();
  const reader = streamRes.body.getReader();
  const parser = createSseParser((frame) => {
    if (frame.event === "message.saved" && frame.data) {
      const payload = JSON.parse(frame.data) as { message?: { body?: string; role?: string } };
      if (payload.message?.role === "owner" && payload.message.body) {
        const resolver = pendingResolvers.get(payload.message.body);
        if (resolver) {
          pendingResolvers.delete(payload.message.body);
          resolver();
        }
      }
    }
  });

  void (async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) parser.push(value);
      }
    } catch {
      // aborted
    }
  })();

  const timingsMs: number[] = [];
  for (let i = 1; i <= 10; i += 1) {
    const bodyText = `Owner reply #${i} (${Date.now()})`;
    const received = new Promise<void>((resolve) => pendingResolvers.set(bodyText, resolve));
    const tStart = Date.now();
    const sendRes = await fetch(`${APP_ORIGIN}/api/owner/conversations/${sess.conversationId}/messages`, {
      method: "POST",
      headers: {
        Origin: APP_ORIGIN,
        Cookie: cookie,
        "X-CSRF-Token": loginData.csrfToken,
        "Idempotency-Key": crypto.randomUUID(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: bodyText, expectedControlVersion: 2 }),
    });
    if (sendRes.status !== 201) throw new Error(`Owner message ${i} failed: ${sendRes.status}`);
    await received;
    timingsMs.push(Date.now() - tStart);
  }

  abort.abort();
  const sorted = [...timingsMs].sort((a, b) => a - b);
  const medianMs = sorted[Math.floor(sorted.length / 2)]!;
  const maxMs = sorted[sorted.length - 1]!;
  if (maxMs > 2000) {
    throw new Error(`Reply latency exceeded 2000 ms: max=${maxMs}`);
  }

  console.log(
    JSON.stringify({
      event: "day4.compose_journey.ok",
      extraOriginEnforced: true,
      replyCount: timingsMs.length,
      timingsMs,
      medianMs,
      maxMs,
    })
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
