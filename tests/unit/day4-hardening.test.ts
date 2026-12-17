import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { verifyDatabaseIntegrity } from "@/server/db/migrations";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import { redactLogFields } from "@/server/logging/logger";
import { acceptVisitorMessage, createVisitorSession } from "@/server/widget/service";
import { reconcileStrandedTurn } from "@/server/widget/recovery";
import { MODEL_FINGERPRINT, VECTOR_DIMS, type LocalEmbedder } from "@/worker/embeddings";

const tempDirs: string[] = [];

function createTempDbPath(name = "d4.sqlite"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-d4-"));
  tempDirs.push(dir);
  return path.join(dir, name);
}

function makeStubEmbedder(): LocalEmbedder {
  const vec = new Float32Array(VECTOR_DIMS);
  vec[0] = 1;
  return {
    fingerprint: MODEL_FINGERPRINT,
    countTokens: (s) => s.split(/\s+/).filter(Boolean).length,
    embed: async () => new Float32Array(vec),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Day 4 hardening, rate limits, recovery, and backup (T42-T44, V14-V15)", () => {
  it("redacts secrets, tokens, emails, IPs, and message bodies in structured logs", () => {
    const safe = redactLogFields({
      requestId: "req_1",
      password: "secret-password",
      apiKey: "AIza-secret",
      clientIp: "203.0.113.5",
      body: "visitor question",
      nested: { token: "tok_123", durationMs: 42 },
    });
    expect(safe).toEqual({
      requestId: "req_1",
      password: "[REDACTED]",
      apiKey: "[REDACTED]",
      clientIp: "[REDACTED]",
      body: "[REDACTED]",
      nested: { token: "[REDACTED]", durationMs: 42 },
    });
  });

  it("enforces R06 per-session rate limit without charging valid Idempotency-Key retries", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "UTC",
      APP_SECRET: "j".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });
      db.prepare("INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES ('orig1', ?, 'http://127.0.0.1:8080', ?)").run(
        boot.siteId,
        Date.now()
      );

      const sess = createVisitorSession(db, boot.siteId, "orig1");
      const vsId = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(sess.conversationId) as { visitor_session_id: string }).visitor_session_id;
      const baseTime = 1_700_000_000_000;

      // Send 10 accepted messages in 1 minute (using greetings so turn doesn't stay busy)
      for (let i = 0; i < 10; i += 1) {
        const res = acceptVisitorMessage(db, {
          siteId: boot.siteId,
          sessionId: vsId,
          conversationId: sess.conversationId,
          text: "hi",
          actionId: `act-${i}`,
          appSecret: config.APP_SECRET,
          clientIp: "198.51.100.1",
          nowMs: baseTime + i * 100,
        });
        expect(res.status).toBe(202);
      }

      // Retry of act-0 MUST succeed without counting against quota
      const retry = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsId,
        conversationId: sess.conversationId,
        text: "hi",
        actionId: "act-0",
        appSecret: config.APP_SECRET,
        clientIp: "198.51.100.1",
        nowMs: baseTime + 2000,
      });
      expect(retry.status).toBe(202);

      // 11th distinct message within 60s gets 429 with Retry-After
      const throttled = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsId,
        conversationId: sess.conversationId,
        text: "hello",
        actionId: "act-10",
        appSecret: config.APP_SECRET,
        clientIp: "198.51.100.1",
        nowMs: baseTime + 3000,
      });
      expect(throttled.status).toBe(429);
      if (throttled.status === 429) {
        expect(throttled.retryAfterSeconds).toBeGreaterThan(0);
      }

      // After 61 seconds, window expires and message succeeds
      const afterWindow = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsId,
        conversationId: sess.conversationId,
        text: "hello",
        actionId: "act-11",
        appSecret: config.APP_SECRET,
        clientIp: "198.51.100.1",
        nowMs: baseTime + 61_000,
      });
      expect(afterWindow.status).toBe(202);
    } finally {
      db.close();
    }
  }, 15_000);

  it("reconciles stranded bot turns when worker heartbeat and job lease expire, and supports consistent backup", async () => {
    const dbPath = createTempDbPath("primary.sqlite");
    const backupPath = createTempDbPath("backup.sqlite");
    const db = openDatabase(dbPath);
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "UTC",
      APP_SECRET: "k".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });
      db.prepare("INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES ('orig1', ?, 'http://127.0.0.1:8080', ?)").run(
        boot.siteId,
        Date.now()
      );
      const sess = createVisitorSession(db, boot.siteId, "orig1");
      const vsId = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(sess.conversationId) as { visitor_session_id: string }).visitor_session_id;

      const t0 = 1_700_000_000_000;
      acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsId,
        conversationId: sess.conversationId,
        text: "How much is a tune-up?",
        actionId: "q-stranded",
        nowMs: t0,
      });

      // Simulate worker claiming the job, starting a model call, and crashing
      db.prepare(
        "INSERT INTO worker_status (id, worker_id, last_seen_at, model_fingerprint, state) VALUES (1, 'wrk_dead', ?, 'fp', 'ready')"
      ).run(t0);
      db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'wrk_dead', lease_until = ?").run(
        t0 + 10_000
      );
      const vMsg = db.prepare("SELECT id FROM messages WHERE client_action_id = 'q-stranded'").get() as { id: string };
      db.prepare(
        "INSERT INTO model_calls (id, site_id, visitor_message_id, model, started_at, outcome, usage_state, price_snapshot_json) VALUES ('mc_s', ?, ?, 'gemini-3.5-flash-lite', ?, 'started', 'pending', '{}')"
      ).run(boot.siteId, vMsg.id, t0);

      // 25 seconds later: worker heartbeat > 20s stale AND lease expired
      const reconciled = reconcileStrandedTurn(db, boot.siteId, sess.conversationId, t0 + 25_000);
      expect(reconciled).toBe(true);

      const convAfter = db
        .prepare("SELECT state, waiting_reason, active_turn_id FROM conversations WHERE id = ?")
        .get(sess.conversationId) as { state: string; waiting_reason: string; active_turn_id: string | null };
      expect(convAfter.state).toBe("waiting");
      expect(convAfter.waiting_reason).toBe("service_error");
      expect(convAfter.active_turn_id).toBeNull();

      const callAfter = db
        .prepare("SELECT outcome, usage_state FROM model_calls WHERE id = 'mc_s'")
        .get() as { outcome: string; usage_state: string };
      expect(callAfter).toEqual({ outcome: "interrupted", usage_state: "missing" });

      // Consistent online backup + integrity verification
      await db.backup(backupPath);
      const restored = openDatabase(backupPath);
      try {
        const checks = verifyDatabaseIntegrity(restored);
        expect(checks.integrityOk).toBe(true);
        expect(checks.foreignKeyViolations).toEqual([]);
      } finally {
        restored.close();
      }
    } finally {
      db.close();
    }
  }, 15_000);
});
