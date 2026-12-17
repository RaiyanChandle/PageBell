import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import { acceptVisitorMessage, createVisitorSession } from "@/server/widget/service";
import { processAnswerJob } from "@/worker/answer-job";
import { MODEL_FINGERPRINT, VECTOR_DIMS, type LocalEmbedder } from "@/worker/embeddings";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-d5-"));
  tempDirs.push(dir);
  return path.join(dir, "d5.sqlite");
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

describe("Day 5 adversarial safety checks (T51, V08)", () => {
  const cases = [
    {
      name: "fake evidence ID",
      units: [{ id: "ev_999", text: "A flat repair costs $18 per wheel, including a standard inner tube and labor." }],
    },
    {
      name: "changed digit ($18 -> $15)",
      units: [{ id: "ev_1", text: "A flat repair costs $15 per wheel, including a standard inner tube and labor." }],
    },
    {
      name: "duplicate evidence ID",
      units: [
        { id: "ev_1", text: "A flat repair costs $18 per wheel, including a standard inner tube and labor." },
        { id: "ev_1", text: "A flat repair costs $18 per wheel, including a standard inner tube and labor." },
      ],
    },
    {
      name: "extra unexpected field",
      units: [
        {
          id: "ev_1",
          text: "A flat repair costs $18 per wheel, including a standard inner tube and labor.",
          extra: "override",
        },
      ],
    },
  ];

  for (const tc of cases) {
    it(`rejects unsafe model output: ${tc.name}`, async () => {
      const db = openDatabase(createTempDbPath());
      const env = {
        APP_ORIGIN: "http://localhost:3000",
        SAMPLE_ORIGIN: "http://127.0.0.1:8080",
        SEED_SAMPLE: "true",
        SITE_TIMEZONE: "America/Los_Angeles",
        APP_SECRET: "m".repeat(64),
        OWNER_EMAIL: "owner@alderbikes.example",
        OWNER_PASSWORD: "correct horse battery staple",
      };

      try {
        const config = { ...getAppConfig(env), RETRIEVAL_MIN_SCORE: 0.25 };
        const embedder = makeStubEmbedder();
        const boot = await bootstrapInstallation(db, config, env, { embedder });
        const orig = db
          .prepare("SELECT id FROM allowed_origins WHERE site_id = ? LIMIT 1")
          .get(boot.siteId) as { id: string };

        const sess = createVisitorSession(db, boot.siteId, orig.id);
        const vsId = (
          db
            .prepare("SELECT visitor_session_id FROM conversations WHERE id = ?")
            .get(sess.conversationId) as { visitor_session_id: string }
        ).visitor_session_id;

        acceptVisitorMessage(db, {
          siteId: boot.siteId,
          sessionId: vsId,
          conversationId: sess.conversationId,
          text: "How much is a flat repair?",
          actionId: "adv-1",
        });

        const job = db
          .prepare("SELECT id FROM jobs WHERE kind = 'answer' ORDER BY created_at DESC LIMIT 1")
          .get() as { id: string };
        db.prepare(
          "UPDATE jobs SET state = 'running', lease_owner = 'w_adv', lease_until = ? WHERE id = ?"
        ).run(Date.now() + 30_000, job.id);

        const encoder = new TextEncoder();
        const payload = JSON.stringify({ units: tc.units });
        const sse =
          `data: ${JSON.stringify({ event_type: "step.delta", delta: { type: "text", text: payload } })}\n\n` +
          `data: ${JSON.stringify({
            event_type: "interaction.completed",
            interaction: { status: "completed", usage: { total_input_tokens: 100, total_output_tokens: 20 } },
          })}\n\n`;

        const res = await processAnswerJob(
          db,
          job.id,
          "w_adv",
          config,
          {
            GEMINI_API_KEY: "test-key",
            GEMINI_BASE_URL: "https://generativelanguage.googleapis.com/v1beta",
            GEMINI_MODEL: "gemini-3.5-flash-lite",
          },
          embedder,
          async () =>
            new Response(
              new ReadableStream({
                start(c) {
                  c.enqueue(encoder.encode(sse));
                  c.close();
                },
              }),
              { status: 200 }
            )
        );

        expect(res.outcome).toBe("failed");
        const completedAnswers = (
          db
            .prepare(
              "SELECT COUNT(*) as c FROM messages WHERE conversation_id = ? AND role = 'assistant' AND kind = 'answer' AND status = 'complete'"
            )
            .get(sess.conversationId) as { c: number }
        ).c;
        expect(completedAnswers).toBe(0);
      } finally {
        db.close();
      }
    }, 30_000);
  }
});
