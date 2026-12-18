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
  getConversationSnapshot,
} from "@/server/widget/service";
import { processAnswerJob } from "@/worker/answer-job";
import { getLocalEmbedder } from "@/worker/embeddings";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-turn-"));
  tempDirs.push(dir);
  return path.join(dir, "turn.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("First complete visitor turn (T15)", () => {
  it("accepts one visitor message idempotently, streams a cited unit, and persists snapshot", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "true",
      SITE_TIMEZONE: "America/Los_Angeles",
      APP_SECRET: "c".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const appConfig = { ...getAppConfig(env), RETRIEVAL_MIN_SCORE: 0.3 };
      const embedder = await getLocalEmbedder(appConfig.MODEL_DIR);
      const boot = await bootstrapInstallation(db, appConfig, env, { embedder });
      const originRow = db
        .prepare("SELECT id FROM allowed_origins WHERE site_id = ?")
        .get(boot.siteId) as { id: string };

      const session = createVisitorSession(db, boot.siteId, originRow.id);
      const vsRow = db
        .prepare("SELECT id FROM visitor_sessions WHERE site_id = ?")
        .get(boot.siteId) as { id: string };

      const firstSend = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsRow.id,
        conversationId: session.conversationId,
        text: "How much is a flat repair?",
        actionId: "act-1",
      });
      expect(firstSend.status).toBe(202);

      // Identical retry returns same 202 without creating a second message or job
      const retrySend = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsRow.id,
        conversationId: session.conversationId,
        text: "How much is a flat repair?",
        actionId: "act-1",
      });
      expect(retrySend).toEqual(firstSend);

      // Different payload with same key returns 409
      const conflictSend = acceptVisitorMessage(db, {
        siteId: boot.siteId,
        sessionId: vsRow.id,
        conversationId: session.conversationId,
        text: "Different question",
        actionId: "act-1",
      });
      expect(conflictSend.status).toBe(409);

      // Claim the queued job and process with deterministic SSE stream
      const job = db.prepare("SELECT id FROM jobs WHERE kind = 'answer'").get() as { id: string };
      db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'wrk_test', lease_until = ? WHERE id = ?").run(
        Date.now() + 30_000,
        job.id
      );

      const encoder = new TextEncoder();
      const sseBody =
        'data: {"event_type":"step.delta","delta":{"type":"text","text":"{\\"units\\":[{\\"id\\":\\"ev_1\\",\\"text\\":\\"A flat repair costs $18 per wheel, including a standard inner tube and labor.\\"}]}"}}\n\n' +
        'data: {"event_type":"interaction.completed","interaction":{"status":"completed","usage":{"total_input_tokens":200,"total_cached_tokens":0,"total_output_tokens":40,"total_thought_tokens":0,"total_tokens":240}}}\n\n';

      await processAnswerJob(
        db,
        job.id,
        "wrk_test",
        appConfig,
        {
          GEMINI_API_KEY: "test-key-not-real",
          GEMINI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta",
          GEMINI_MODEL: "gemini-3.5-flash-lite",
        },
        embedder,
        async () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(encoder.encode(sseBody));
                controller.close();
              },
            }),
            { status: 200 }
          )
      );

      const snap = getConversationSnapshot(db, boot.siteId, vsRow.id, session.conversationId);
      expect(snap).not.toBeNull();
      expect(snap!.messages).toHaveLength(2);
      expect(snap!.messages[1]!.body).toContain("$18");
      expect(snap!.messages[1]!.citations[0]?.title).toBe("Service prices");

      const calls = db.prepare("SELECT outcome, usage_state FROM model_calls").all() as Array<{
        outcome: string;
        usage_state: string;
      }>;
      expect(calls).toEqual([{ outcome: "completed", usage_state: "complete" }]);

      // Pure greeting / pleasantry stays in bot state without creating a job or model call
      for (const [idx, phrase] of ["hi", "hi how are you", "what can you do?", "ok", "bye", "thanks"].entries()) {
        const greetSend = acceptVisitorMessage(db, {
          siteId: boot.siteId,
          sessionId: vsRow.id,
          conversationId: session.conversationId,
          text: phrase,
          actionId: `act-greet-${idx}`,
        });
        expect(greetSend.status).toBe(202);
        if (greetSend.status === 202) {
          expect(greetSend.body.state).toBe("bot");
        }
      }
      const afterGreetJobs = (db.prepare("SELECT COUNT(*) as c FROM jobs WHERE kind = 'answer'").get() as { c: number }).c;
      expect(afterGreetJobs).toBe(1);
    } finally {
      db.close();
    }
  }, 15_000);
});
