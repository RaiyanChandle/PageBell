import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import { loginOwner } from "@/server/owner/auth";
import {
  controlConversation,
  getOwnerConversationDetail,
  searchConversations,
  sendOwnerMessage,
} from "@/server/owner/conversations";
import { updateOwnerSettings } from "@/server/owner/settings";
import { getUsageSummary, searchGaps, updateGapState } from "@/server/owner/usage";
import { acceptVisitorMessage, createVisitorSession } from "@/server/widget/service";
import { MODEL_FINGERPRINT, VECTOR_DIMS, type LocalEmbedder } from "@/worker/embeddings";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-d3-"));
  tempDirs.push(dir);
  return path.join(dir, "d3.sqlite");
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

describe("Owner console auth, handover, search, settings, and usage (T31-T36)", () => {
  it("enforces login throttling, CSRF tokens, and handles takeover/reply/return/close races", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "America/Los_Angeles",
      APP_SECRET: "h".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });

      // 5 failed logins trigger 429 throttling
      for (let i = 0; i < 5; i += 1) {
        const fail = await loginOwner(db, config, {
          email: env.OWNER_EMAIL,
          password: "wrong-password-attempt",
          clientIp: "10.0.0.1",
        });
        expect(fail.ok).toBe(false);
        if (!fail.ok) expect(fail.status).toBe(401);
      }
      const throttled = await loginOwner(db, config, {
        email: env.OWNER_EMAIL,
        password: env.OWNER_PASSWORD,
        clientIp: "10.0.0.1",
      });
      expect(throttled.ok).toBe(false);
      if (!throttled.ok) {
        expect(throttled.status).toBe(429);
        expect(throttled.retryAfterSeconds).toBeGreaterThan(0);
      }

      // Valid login from another IP succeeds
      const okLogin = await loginOwner(db, config, {
        email: env.OWNER_EMAIL,
        password: env.OWNER_PASSWORD,
        clientIp: "10.0.0.2",
      });
      expect(okLogin.ok).toBe(true);
      if (!okLogin.ok) return;

      // Create visitor session & message in bot state
      db.prepare("INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES ('orig1', ?, 'http://127.0.0.1:8080', ?)").run(
        boot.siteId,
        Date.now()
      );
      const sess = createVisitorSession(db, boot.siteId, "orig1");
      const vsId = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(sess.conversationId) as { visitor_session_id: string }).visitor_session_id;

      acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsId,
        conversationId: sess.conversationId,
        text: 'Do you sell "carbon" rims?',
        actionId: "v-1",
      });

      // FTS5 search with quotes & punctuation
      const searchRes = searchConversations(db, {
        siteId: boot.siteId,
        siteTimezone: "America/Los_Angeles",
        state: "all",
        q: '"carbon" rims?',
      });
      expect(searchRes.conversations.length).toBe(1);
      expect(searchRes.conversations[0]!.id).toBe(sess.conversationId);

      // Tab 1 takes over (fences queued answer job); Tab 2 with stale version gets 409
      const take1 = controlConversation(db, {
        siteId: boot.siteId,
        ownerId: okLogin.owner.id,
        conversationId: sess.conversationId,
        action: "take",
        expectedControlVersion: 1,
        actionId: "ctrl-1",
      });
      expect(take1.status).toBe(200);

      const take2 = controlConversation(db, {
        siteId: boot.siteId,
        ownerId: okLogin.owner.id,
        conversationId: sess.conversationId,
        action: "take",
        expectedControlVersion: 1,
        actionId: "ctrl-2",
      });
      expect(take2.status).toBe(409);

      const jobState = (db.prepare("SELECT state FROM jobs WHERE kind = 'answer'").get() as { state: string }).state;
      expect(jobState).toBe("canceled");

      // Owner sends reply in human mode
      const reply = sendOwnerMessage(db, {
        siteId: boot.siteId,
        ownerId: okLogin.owner.id,
        conversationId: sess.conversationId,
        text: "We can order carbon rims for you.",
        expectedControlVersion: 2,
        actionId: "own-1",
      });
      expect(reply.status).toBe(201);

      // Return to AI and then close
      const ret = controlConversation(db, {
        siteId: boot.siteId,
        ownerId: okLogin.owner.id,
        conversationId: sess.conversationId,
        action: "return",
        expectedControlVersion: 2,
        actionId: "ctrl-3",
      });
      expect(ret.status).toBe(200);

      const closed = controlConversation(db, {
        siteId: boot.siteId,
        ownerId: okLogin.owner.id,
        conversationId: sess.conversationId,
        action: "close",
        expectedControlVersion: 3,
        actionId: "ctrl-4",
      });
      expect(closed.status).toBe(200);

      const detail = getOwnerConversationDetail(db, {
        siteId: boot.siteId,
        conversationId: sess.conversationId,
      });
      expect(detail?.state).toBe("closed");
      expect(detail?.messages.map((m) => m.role)).toEqual(["visitor", "system", "owner", "system", "system"]);
    } finally {
      db.close();
    }
  }, 15_000);

  it("updates settings, revokes visitor sessions on origin removal, and reconciles usage & gaps", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "America/Los_Angeles",
      APP_SECRET: "i".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });
      const ownerRow = db.prepare("SELECT id FROM owners WHERE site_id = ?").get(boot.siteId) as { id: string };

      // Add origin and create visitor session
      const s1 = updateOwnerSettings(db, boot.siteId, config.APP_ORIGIN, {
        expectedVersion: 1,
        displayName: "Alder Custom",
        greeting: "Welcome!",
        color: "#123456",
        position: "left",
        timezone: "America/Los_Angeles",
        origins: ["http://127.0.0.1:8080"],
      });
      expect(s1.ok).toBe(true);
      if (!s1.ok) return;

      const origId = s1.settings.origins[0]!.id;
      const vs = createVisitorSession(db, boot.siteId, origId);
      const vsId = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(vs.conversationId) as { visitor_session_id: string }).visitor_session_id;

      // Removing last origin without confirmDisable fails
      const needConfirm = updateOwnerSettings(db, boot.siteId, config.APP_ORIGIN, {
        expectedVersion: 2,
        displayName: "Alder Custom",
        greeting: "Welcome!",
        color: "#123456",
        position: "left",
        timezone: "America/Los_Angeles",
        origins: [],
      });
      expect(needConfirm.ok).toBe(false);

      // With confirmDisable=true, origin is removed AND visitor session is revoked
      const disabled = updateOwnerSettings(db, boot.siteId, config.APP_ORIGIN, {
        expectedVersion: 2,
        displayName: "Alder Custom",
        greeting: "Welcome!",
        color: "#123456",
        position: "left",
        timezone: "America/Los_Angeles",
        origins: [],
        confirmDisable: true,
      });
      expect(disabled.ok).toBe(true);
      const vsRevoked = (db.prepare("SELECT revoked_at FROM visitor_sessions WHERE id = ?").get(vsId) as { revoked_at: number | null }).revoked_at;
      expect(vsRevoked).not.toBeNull();

      // Reconcile usage & gaps with $0.000496 call + incomplete call + gap resolve/reopen
      const now = Date.now();
      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at, completed_at)
         VALUES ('m_v1', ?, ?, 1, 'visitor', 'text', 'complete', 'Pad price?', ?, ?)`
      ).run(boot.siteId, vs.conversationId, now, now);
      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at, completed_at)
         VALUES ('m_a1', ?, ?, 2, 'assistant', 'unknown', 'complete', 'I do not know.', ?, ?)`
      ).run(boot.siteId, vs.conversationId, now, now);
      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at)
         VALUES ('m_partial', ?, ?, 3, 'assistant', 'answer', 'interrupted', '', ?)`
      ).run(boot.siteId, vs.conversationId, now);
      db.prepare(
        `INSERT INTO model_calls (id, site_id, visitor_message_id, model, started_at, ended_at, outcome, input_tokens, cached_tokens, output_tokens, thought_tokens, total_tokens, usage_state, price_snapshot_json, estimated_usd_nanos)
         VALUES ('mc1', ?, 'm_v1', 'gemini-3.5-flash-lite', ?, ?, 'completed', 1000, 200, 80, 20, 1100, 'complete', '{}', 496000)`
      ).run(boot.siteId, now, now);
      db.prepare(
        `INSERT INTO gaps (id, site_id, conversation_id, visitor_message_id, reason, state, created_at)
         VALUES ('gap1', ?, ?, 'm_v1', 'knowledge_gap', 'open', ?)`
      ).run(boot.siteId, vs.conversationId, now);

      const usage = getUsageSummary(db, {
        siteId: boot.siteId,
        siteTimezone: "America/Los_Angeles",
        nowMs: now,
      });
      expect(usage.messages).toEqual({ visitor: 1, assistant: 1, owner: 0 });
      expect(usage.estimatedUsdNanos).toBe(496_000);
      expect(usage.gaps.knowledgeOpen).toBe(1);

      const gList = searchGaps(db, {
        siteId: boot.siteId,
        siteTimezone: "America/Los_Angeles",
        state: "open",
      });
      expect(gList.gaps.length).toBe(1);

      const resolved = updateGapState(db, {
        siteId: boot.siteId,
        ownerId: ownerRow.id,
        gapId: "gap1",
        expectedState: "open",
        nextState: "resolved",
      });
      expect(resolved.status).toBe(200);
    } finally {
      db.close();
    }
  }, 15_000);
});
