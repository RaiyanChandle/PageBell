import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import {
  acceptVisitorMessage,
  createVisitorSession,
  detectExplicitHumanIntent,
  getConversationSnapshot,
} from "@/server/widget/service";
import { requestHumanHandover, restartClosedConversation } from "@/server/widget/handover";
import { processAnswerJob } from "@/worker/answer-job";
import { MODEL_FINGERPRINT, VECTOR_DIMS, type LocalEmbedder } from "@/worker/embeddings";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-d2g-"));
  tempDirs.push(dir);
  return path.join(dir, "d2g.sqlite");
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

describe("Uncertainty, explicit human intent, and handover (T24, V07, V14)", () => {
  it("detects explicit human intent while rejecting negations and non-requests", () => {
    expect(detectExplicitHumanIntent("Agent please")).toBe(true);
    expect(detectExplicitHumanIntent("Can I speak to a human?")).toBe(true);
    expect(detectExplicitHumanIntent("Talk to a person")).toBe(true);

    expect(detectExplicitHumanIntent("How many people work here?")).toBe(false);
    expect(detectExplicitHumanIntent("I don't need an agent")).toBe(false);
    expect(detectExplicitHumanIntent("No human needed")).toBe(false);
  });

  it("handles local abstention, explicit human intent, handover confirmation, and service errors", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "UTC",
      APP_SECRET: "g".repeat(64),
      OWNER_EMAIL: "owner@realshop.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const appConfig = getAppConfig(env);
      const embedder = makeStubEmbedder();
      const boot = await bootstrapInstallation(db, appConfig, env, { embedder });
      db.prepare("INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES ('orig1', ?, 'http://127.0.0.1:8080', ?)").run(
        boot.siteId,
        Date.now()
      );

      // 1. Local abstention on empty index -> 0 Gemini calls, 1 open knowledge_gap, waiting state
      const s1 = createVisitorSession(db, boot.siteId, "orig1");
      const vs1 = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(s1.conversationId) as { visitor_session_id: string }).visitor_session_id;
      const m1 = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vs1,
        conversationId: s1.conversationId,
        text: "What is your refund policy?",
        actionId: "act-u1",
      });
      expect(m1.status).toBe(202);

      const job1 = db.prepare("SELECT id FROM jobs WHERE kind = 'answer'").get() as { id: string };
      db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'w1', lease_until = ? WHERE id = ?").run(
        Date.now() + 30_000,
        job1.id
      );

      const outcome1 = await processAnswerJob(
        db,
        job1.id,
        "w1",
        appConfig,
        {
          GEMINI_API_KEY: "test-key",
          GEMINI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta",
          GEMINI_MODEL: "gemini-3.5-flash-lite",
        },
        embedder,
        async () => {
          throw new Error("Should not call Gemini when local retrieval is empty");
        }
      );
      expect(outcome1.outcome).toBe("abstained_local");
      expect((db.prepare("SELECT COUNT(*) as c FROM model_calls").get() as { c: number }).c).toBe(0);
      expect((db.prepare("SELECT COUNT(*) as c FROM gaps WHERE reason = 'knowledge_gap'").get() as { c: number }).c).toBe(1);

      // Confirm handover twice -> sets human_requested_at once, preserves knowledge_gap, no duplicate gap
      const h1 = requestHumanHandover(db, {
        siteId: boot.siteId,
        sessionId: vs1,
        conversationId: s1.conversationId,
        actionId: "act-h1",
      });
      const h2 = requestHumanHandover(db, {
        siteId: boot.siteId,
        sessionId: vs1,
        conversationId: s1.conversationId,
        actionId: "act-h2",
      });
      expect(h1.status).toBe(200);
      expect(h2.status).toBe(200);
      if (h1.status === 200 && h2.status === 200) {
        expect(h1.body.reason).toBe("knowledge_gap");
        expect(h2.body.humanRequestedAt).toBe(h1.body.humanRequestedAt);
      }
      expect((db.prepare("SELECT COUNT(*) as c FROM gaps").get() as { c: number }).c).toBe(1);

      // 2. Explicit human intent -> waiting without AI or knowledge gap
      const s2 = createVisitorSession(db, boot.siteId, "orig1");
      const vs2 = (db.prepare("SELECT visitor_session_id FROM conversations WHERE id = ?").get(s2.conversationId) as { visitor_session_id: string }).visitor_session_id;
      const m2 = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vs2,
        conversationId: s2.conversationId,
        text: "Can I speak to a human?",
        actionId: "act-u2",
      });
      expect(m2.status).toBe(202);
      if (m2.status === 202) {
        expect(m2.body.state).toBe("waiting");
      }
      const snap2 = getConversationSnapshot(db, boot.siteId, vs2, s2.conversationId);
      expect(snap2?.waitingReason).toBe("visitor_request");
      expect((db.prepare("SELECT COUNT(*) as c FROM gaps").get() as { c: number }).c).toBe(1); // unchanged!

      // 3. Restart closed conversation creates fresh bot conversation
      db.prepare("UPDATE conversations SET state = 'closed', closed_at = ? WHERE id = ?").run(
        Date.now(),
        s2.conversationId
      );
      const restarted = restartClosedConversation(db, {
        siteId: boot.siteId,
        sessionId: vs2,
        closedConversationId: s2.conversationId,
        actionId: "act-r1",
      });
      expect(restarted.status).toBe(201);
    } finally {
      db.close();
    }
  }, 15_000);
});
