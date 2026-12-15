import type { SqliteDatabase } from "@/server/db/connection";
import { generateId, sha256Hex } from "@/server/security/crypto";
import type { CitationDto, MessageDto } from "@/server/widget/service";

type HandoverResult =
  | {
      status: 200;
      body: {
        state: "waiting";
        reason: string;
        humanRequestedAt: string;
        controlVersion: number;
      };
    }
  | { status: 404 | 409; code: string; message: string };

export function requestHumanHandover(
  db: SqliteDatabase,
  params: {
    siteId: string;
    sessionId: string;
    conversationId: string;
    actionId: string;
  }
): HandoverResult {
  const { siteId, sessionId, conversationId, actionId } = params;
  const digest = sha256Hex(JSON.stringify({ op: "handover", conversationId }));
  const now = Date.now();

  return db.transaction((): HandoverResult => {
    const existingAction = db
      .prepare(
        `SELECT request_digest, result_code, safe_result_json
         FROM actions
         WHERE site_id = ? AND principal_type = 'visitor' AND principal_id = ? AND action_id = ?`
      )
      .get(siteId, sessionId, actionId) as
      | { request_digest: string; result_code: number; safe_result_json: string }
      | undefined;

    if (existingAction) {
      if (existingAction.request_digest !== digest) {
        return {
          status: 409,
          code: "idempotency_conflict",
          message: "Idempotency-Key reused with different request payload.",
        };
      }
      return {
        status: 200,
        body: JSON.parse(existingAction.safe_result_json),
      };
    }

    const conv = db
      .prepare(
        `SELECT id, state, waiting_reason, human_requested_at, control_version, active_turn_id
         FROM conversations
         WHERE site_id = ? AND id = ? AND visitor_session_id = ?`
      )
      .get(siteId, conversationId, sessionId) as
      | {
          id: string;
          state: "bot" | "waiting" | "human" | "closed";
          waiting_reason: string | null;
          human_requested_at: number | null;
          control_version: number;
          active_turn_id: string | null;
        }
      | undefined;

    if (!conv) {
      return { status: 404, code: "not_found", message: "Conversation not found." };
    }
    if (conv.state === "closed" || conv.state === "human") {
      return {
        status: 409,
        code: "invalid_state",
        message: "Cannot request handover in the current conversation state.",
      };
    }

    let reason = conv.waiting_reason ?? "visitor_request";
    let humanRequestedAtMs = conv.human_requested_at ?? now;
    let newVersion = conv.control_version;

    if (conv.state === "bot") {
      reason = "visitor_request";
      humanRequestedAtMs = now;
      newVersion = conv.control_version + 1;

      if (conv.active_turn_id) {
        db.prepare(
          `UPDATE jobs SET state = 'canceled', updated_at = ?
           WHERE kind = 'answer' AND visitor_message_id = ? AND state IN ('queued', 'running')`
        ).run(now, conv.active_turn_id);
        db.prepare(
          "UPDATE messages SET status = 'interrupted', body = '' WHERE conversation_id = ? AND reply_to_id = ? AND status = 'partial'"
        ).run(conversationId, conv.active_turn_id);
      }

      db.prepare(
        `UPDATE conversations
         SET state = 'waiting', waiting_reason = 'visitor_request', human_requested_at = ?, control_version = ?, active_turn_id = NULL
         WHERE id = ?`
      ).run(humanRequestedAtMs, newVersion, conversationId);
    } else if (conv.human_requested_at === null) {
      // Confirming an automatic wait sets human_requested_at once and preserves original gap reason
      db.prepare("UPDATE conversations SET human_requested_at = ? WHERE id = ?").run(
        humanRequestedAtMs,
        conversationId
      );
    }

    const humanRequestedAt = new Date(humanRequestedAtMs).toISOString();

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'thread.changed', ?, ?, ?)`
    ).run(
      siteId,
      conversationId,
      newVersion,
      JSON.stringify({
        conversationId,
        state: "waiting",
        waitingReason: reason,
        humanRequestedAt,
        controlVersion: newVersion,
      }),
      now
    );

    const responseBody = {
      state: "waiting" as const,
      reason,
      humanRequestedAt,
      controlVersion: newVersion,
    };

    db.prepare(
      `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
       VALUES (?, 'visitor', ?, ?, 'handover', ?, ?, 200, ?, ?)`
    ).run(siteId, sessionId, actionId, digest, conversationId, JSON.stringify(responseBody), now);

    return { status: 200, body: responseBody };
  })();
}

export function getConversationHistory(
  db: SqliteDatabase,
  siteId: string,
  sessionId: string,
  conversationId: string,
  beforeSeq: number
) {
  const conv = db
    .prepare("SELECT id FROM conversations WHERE site_id = ? AND id = ? AND visitor_session_id = ?")
    .get(siteId, conversationId, sessionId) as { id: string } | undefined;

  if (!conv) return null;

  const msgRows = db
    .prepare(
      `SELECT id, seq, role, kind, status, body, reply_to_id, client_action_id, created_at, completed_at
       FROM messages
       WHERE site_id = ? AND conversation_id = ? AND seq < ?
       ORDER BY seq DESC
       LIMIT 51`
    )
    .all(siteId, conversationId, beforeSeq) as Array<{
    id: string;
    seq: number;
    role: MessageDto["role"];
    kind: MessageDto["kind"];
    status: MessageDto["status"];
    body: string;
    reply_to_id: string | null;
    client_action_id: string | null;
    created_at: number;
    completed_at: number | null;
  }>;

  const hasOlder = msgRows.length > 50;
  const page = msgRows.slice(0, 50).reverse();

  const citationsByMessage = new Map<string, CitationDto[]>();
  if (page.length > 0) {
    const placeholders = page.map(() => "?").join(",");
    const citRows = db
      .prepare(
        `SELECT message_id, unit_index, title_snapshot, revision_number, page_number, excerpt_snapshot
         FROM citations
         WHERE site_id = ? AND message_id IN (${placeholders})
         ORDER BY unit_index ASC`
      )
      .all(siteId, ...page.map((m) => m.id)) as Array<{
      message_id: string;
      unit_index: number;
      title_snapshot: string;
      revision_number: number;
      page_number: number | null;
      excerpt_snapshot: string;
    }>;

    for (const c of citRows) {
      const list = citationsByMessage.get(c.message_id) ?? [];
      list.push({
        unitIndex: c.unit_index,
        title: c.title_snapshot,
        revision: c.revision_number,
        page: c.page_number,
        excerpt: c.excerpt_snapshot,
      });
      citationsByMessage.set(c.message_id, list);
    }
  }

  return {
    messages: page.map((m) => ({
      id: m.id,
      seq: m.seq,
      role: m.role,
      kind: m.kind,
      status: m.status,
      body: m.body,
      replyToId: m.reply_to_id,
      clientActionId: m.client_action_id,
      createdAt: new Date(m.created_at).toISOString(),
      completedAt: m.completed_at ? new Date(m.completed_at).toISOString() : null,
      citations: citationsByMessage.get(m.id) ?? [],
    })),
    hasOlder,
    olderBeforeSeq: hasOlder && page[0] ? page[0].seq : null,
  };
}

type RestartResult =
  | { status: 201; body: { conversationId: string; state: "bot" } }
  | { status: 404 | 409; code: string; message: string };

export function restartClosedConversation(
  db: SqliteDatabase,
  params: {
    siteId: string;
    sessionId: string;
    closedConversationId: string;
    actionId: string;
  }
): RestartResult {
  const { siteId, sessionId, closedConversationId, actionId } = params;
  const digest = sha256Hex(JSON.stringify({ op: "restart", closedConversationId }));
  const now = Date.now();

  return db.transaction((): RestartResult => {
    const existingAction = db
      .prepare(
        `SELECT request_digest, result_code, safe_result_json
         FROM actions
         WHERE site_id = ? AND principal_type = 'visitor' AND principal_id = ? AND action_id = ?`
      )
      .get(siteId, sessionId, actionId) as
      | { request_digest: string; result_code: number; safe_result_json: string }
      | undefined;

    if (existingAction) {
      if (existingAction.request_digest !== digest) {
        return {
          status: 409,
          code: "idempotency_conflict",
          message: "Idempotency-Key reused with different request payload.",
        };
      }
      return { status: 201, body: JSON.parse(existingAction.safe_result_json) };
    }

    const conv = db
      .prepare("SELECT id, state FROM conversations WHERE site_id = ? AND id = ? AND visitor_session_id = ?")
      .get(siteId, closedConversationId, sessionId) as { id: string; state: string } | undefined;

    if (!conv) {
      return { status: 404, code: "not_found", message: "Conversation not found." };
    }
    if (conv.state !== "closed") {
      return {
        status: 409,
        code: "conversation_not_closed",
        message: "Only a closed conversation can be restarted.",
      };
    }

    const newConversationId = generateId("conv");
    db.prepare(
      `INSERT INTO conversations (id, site_id, visitor_session_id, state, control_version, next_seq, last_message_at, created_at)
       VALUES (?, ?, ?, 'bot', 1, 1, ?, ?)`
    ).run(newConversationId, siteId, sessionId, now, now);

    const responseBody = { conversationId: newConversationId, state: "bot" as const };
    db.prepare(
      `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
       VALUES (?, 'visitor', ?, ?, 'restart', ?, ?, 201, ?, ?)`
    ).run(siteId, sessionId, actionId, digest, newConversationId, JSON.stringify(responseBody), now);

    return { status: 201, body: responseBody };
  })();
}
