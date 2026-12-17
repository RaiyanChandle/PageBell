import type { SqliteDatabase } from "@/server/db/connection";
import { generateId } from "@/server/security/crypto";

const WORKER_STALE_MS = 20_000;

/**
 * Reconciles a stranded bot turn when both the worker heartbeat and job lease
 * have expired (docs/architecture.md Failure handling).
 */
export function reconcileStrandedTurn(
  db: SqliteDatabase,
  siteId: string,
  conversationId: string,
  nowMs = Date.now()
): boolean {
  return db.transaction((): boolean => {
    const conv = db
      .prepare(
        `SELECT id, state, control_version, active_turn_id, next_seq
         FROM conversations
         WHERE site_id = ? AND id = ?`
      )
      .get(siteId, conversationId) as
      | {
          id: string;
          state: string;
          control_version: number;
          active_turn_id: string | null;
          next_seq: number;
        }
      | undefined;

    if (!conv || conv.state !== "bot" || !conv.active_turn_id) {
      return false;
    }

    const worker = db
      .prepare("SELECT last_seen_at FROM worker_status WHERE id = 1")
      .get() as { last_seen_at: number } | undefined;

    const workerStale = !worker || nowMs - worker.last_seen_at > WORKER_STALE_MS;
    if (!workerStale) {
      return false;
    }

    const job = db
      .prepare(
        `SELECT id, state, lease_until, created_at, attempts
         FROM jobs
         WHERE kind = 'answer' AND visitor_message_id = ?`
      )
      .get(conv.active_turn_id) as
      | {
          id: string;
          state: string;
          lease_until: number | null;
          created_at: number;
          attempts: number;
        }
      | undefined;

    const jobStranded =
      !job ||
      (job.state === "running" && (job.lease_until ?? 0) < nowMs) ||
      (job.state === "queued" && nowMs - job.created_at > WORKER_STALE_MS) ||
      job.attempts >= 3;

    if (!jobStranded) {
      return false;
    }

    if (job && (job.state === "queued" || job.state === "running")) {
      db.prepare("UPDATE jobs SET state = 'failed', error_code = 'worker_unavailable', updated_at = ? WHERE id = ?").run(
        nowMs,
        job.id
      );
    }

    const partial = db
      .prepare("SELECT id FROM messages WHERE conversation_id = ? AND reply_to_id = ? AND status = 'partial'")
      .get(conv.id, conv.active_turn_id) as { id: string } | undefined;

    if (partial) {
      db.prepare("UPDATE messages SET status = 'interrupted', body = '' WHERE id = ?").run(partial.id);
      db.prepare(
        `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
         VALUES (?, ?, 'both', 'answer.withdrawn', ?, ?, ?, ?)`
      ).run(
        siteId,
        conv.id,
        partial.id,
        conv.control_version,
        JSON.stringify({ conversationId: conv.id, messageId: partial.id }),
        nowMs
      );
    }

    db.prepare(
      `UPDATE model_calls
       SET ended_at = ?, outcome = 'interrupted', usage_state = 'missing'
       WHERE visitor_message_id = ? AND outcome = 'started'`
    ).run(nowMs, conv.active_turn_id);

    const noticeId = generateId("msg");
    const seq = conv.next_seq;
    const newVersion = conv.control_version + 1;
    const bodyText = "I can’t check the answer right now. I’ve sent your question to the team.";

    db.prepare(
      `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at, completed_at)
       VALUES (?, ?, ?, ?, 'assistant', 'notice', 'complete', ?, ?, ?, ?)`
    ).run(noticeId, siteId, conv.id, seq, bodyText, conv.active_turn_id, nowMs, nowMs);

    db.prepare(
      `UPDATE conversations
       SET state = 'waiting', waiting_reason = 'service_error', control_version = ?, active_turn_id = NULL, next_seq = ?, last_message_at = ?
       WHERE id = ?`
    ).run(newVersion, seq + 1, nowMs, conv.id);

    db.prepare(
      `INSERT OR IGNORE INTO gaps (id, site_id, conversation_id, visitor_message_id, reason, state, created_at)
       VALUES (?, ?, ?, ?, 'service_error', 'open', ?)`
    ).run(generateId("gap"), siteId, conv.id, conv.active_turn_id, nowMs);

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'answer.final', ?, ?, ?, ?)`
    ).run(
      siteId,
      conv.id,
      noticeId,
      newVersion,
      JSON.stringify({
        conversationId: conv.id,
        message: {
          id: noticeId,
          seq,
          role: "assistant",
          kind: "notice",
          status: "complete",
          body: bodyText,
          replyToId: conv.active_turn_id,
          clientActionId: null,
          createdAt: new Date(nowMs).toISOString(),
          completedAt: new Date(nowMs).toISOString(),
          citations: [],
        },
      }),
      nowMs
    );

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'thread.changed', ?, ?, ?)`
    ).run(
      siteId,
      conv.id,
      newVersion,
      JSON.stringify({
        conversationId: conv.id,
        state: "waiting",
        waitingReason: "service_error",
        humanRequestedAt: null,
        controlVersion: newVersion,
      }),
      nowMs
    );

    return true;
  })();
}
