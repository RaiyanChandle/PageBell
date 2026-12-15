import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getAppConfig, getGeminiConfig } from "../src/server/config/env";
import { openDatabase } from "../src/server/db/connection";
import { bootstrapInstallation } from "../src/server/bootstrap/init";
import { acceptVisitorMessage, createVisitorSession, getConversationSnapshot } from "../src/server/widget/service";
import { getLocalEmbedder } from "../src/worker/embeddings";
import { processAnswerJob } from "../src/worker/answer-job";

async function runPrompt(
  db: ReturnType<typeof openDatabase>,
  siteId: string,
  originId: string,
  appConfig: ReturnType<typeof getAppConfig>,
  geminiConfig: ReturnType<typeof getGeminiConfig>,
  embedder: Awaited<ReturnType<typeof getLocalEmbedder>>,
  question: string
) {
  const sess = createVisitorSession(db, siteId, originId);
  const vsRow = db
    .prepare("SELECT visitor_session_id FROM conversations WHERE id = ?")
    .get(sess.conversationId) as { visitor_session_id: string };

  acceptVisitorMessage(db, {
    siteId,
    sessionId: vsRow.visitor_session_id,
    conversationId: sess.conversationId,
    text: question,
    actionId: crypto.randomUUID(),
  });

  const job = db
    .prepare("SELECT id FROM jobs WHERE kind = 'answer' ORDER BY created_at DESC LIMIT 1")
    .get() as { id: string };
  db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'd2_live', lease_until = ? WHERE id = ?").run(
    Date.now() + 30_000,
    job.id
  );

  const res = await processAnswerJob(db, job.id, "d2_live", appConfig, geminiConfig, embedder);
  const snap = getConversationSnapshot(db, siteId, vsRow.visitor_session_id, sess.conversationId);
  const reply = snap?.messages[snap.messages.length - 1];
  return {
    question,
    outcome: res.outcome,
    topScore: res.topScore ? Number(res.topScore.toFixed(4)) : null,
    state: snap?.state,
    replyBody: reply?.body,
    citations: reply?.citations.map((c) => ({ title: c.title, page: c.page })) ?? [],
  };
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-d2live-"));
  const dbPath = path.join(dir, "d2live.sqlite");
  const appConfig = { ...getAppConfig(), DB_PATH: dbPath, RETRIEVAL_MIN_SCORE: 0.25, SEED_SAMPLE: true };
  const geminiConfig = getGeminiConfig();
  const db = openDatabase(dbPath);

  try {
    const embedder = await getLocalEmbedder(appConfig.MODEL_DIR);
    const boot = await bootstrapInstallation(db, appConfig, process.env, { embedder });
    const orig = db.prepare("SELECT id FROM allowed_origins WHERE site_id = ? LIMIT 1").get(boot.siteId) as {
      id: string;
    };

    const results = [];
    for (const q of [
      "What do you charge to fix a puncture?",
      "Can a friend pick up my repaired bike?",
      "How much does a replacement brake pad cost?",
    ]) {
      results.push(await runPrompt(db, boot.siteId, orig.id, appConfig, geminiConfig, embedder, q));
    }

    console.log(JSON.stringify({ event: "day2.live.ok", results }, null, 2));
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
