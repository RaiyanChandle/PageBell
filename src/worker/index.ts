import "dotenv/config";
import { getAppConfig, getGeminiConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { generateId } from "@/server/security/crypto";
import { getLocalEmbedder } from "@/worker/embeddings";
import { processAnswerJob } from "@/worker/answer-job";
import { processIndexJob } from "@/worker/index-job";

const WORKER_ID = generateId("wrk");
const LEASE_MS = 30_000;

async function main(): Promise<void> {
  const appConfig = getAppConfig();
  const geminiConfig = getGeminiConfig();
  const db = openDatabase(appConfig.DB_PATH);
  const embedder = await getLocalEmbedder(appConfig.MODEL_DIR);

  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  const updateHeartbeat = () => {
    const now = Date.now();
    db.prepare(
      `INSERT INTO worker_status (id, worker_id, last_seen_at, model_fingerprint, state, safe_error_code)
       VALUES (1, ?, ?, ?, 'ready', NULL)
       ON CONFLICT(id) DO UPDATE SET
         worker_id = excluded.worker_id,
         last_seen_at = excluded.last_seen_at,
         model_fingerprint = excluded.model_fingerprint,
         state = 'ready',
         safe_error_code = NULL`
    ).run(WORKER_ID, now, embedder.fingerprint);
  };

  updateHeartbeat();
  const heartbeatTimer = setInterval(updateHeartbeat, 5_000);
  console.log(
    JSON.stringify({
      event: "worker.started",
      workerId: WORKER_ID,
      modelFingerprint: embedder.fingerprint,
    })
  );

  try {
    while (!stopping) {
      const now = Date.now();
      // Prioritize visitor answer jobs before indexing jobs (docs/architecture.md)
      const claimed = db.transaction(() => {
        const candidate = db
          .prepare(
            `SELECT id, kind FROM jobs
             WHERE ((state = 'queued' AND next_run_at <= ?) OR (state = 'running' AND lease_until < ?))
               AND attempts < 3
             ORDER BY CASE WHEN kind = 'answer' THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`
          )
          .get(now, now) as { id: string; kind: "answer" | "index" } | undefined;

        if (!candidate) return null;

        const res = db
          .prepare(
            `UPDATE jobs
             SET state = 'running', lease_owner = ?, lease_until = ?, attempts = attempts + 1, updated_at = ?
             WHERE id = ? AND (state = 'queued' OR (state = 'running' AND lease_until < ?))`
          )
          .run(WORKER_ID, now + LEASE_MS, now, candidate.id, now);

        return res.changes > 0 ? candidate : null;
      })();

      if (claimed) {
        if (claimed.kind === "answer") {
          await processAnswerJob(db, claimed.id, WORKER_ID, appConfig, geminiConfig, embedder);
        } else {
          await processIndexJob(db, claimed.id, WORKER_ID, embedder);
        }
      } else {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  } finally {
    clearInterval(heartbeatTimer);
    db.close();
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      event: "worker.crashed",
      message: err instanceof Error ? err.message : "Unknown worker error",
    })
  );
  process.exit(1);
});
