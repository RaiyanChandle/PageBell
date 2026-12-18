import type { SqliteDatabase } from "@/server/db/connection";
import { generateId, generateOpaqueToken, sha256Hex } from "@/server/security/crypto";
import { checkRateLimit } from "@/server/security/rate-limit";
import { reconcileStrandedTurn } from "@/server/widget/recovery";

export const PROCESSING_DISCLOSURE =
  "AI replies use this shop’s published information. Your question and relevant excerpts are sent to Google Gemini. The shop stores this conversation. Please leave out passwords and payment details.";

const PURE_GREETING_RE =
  /^(hi|hello|hey|howdy|hiya|yo|hola|good\s+morning|good\s+afternoon|good\s+evening|hi\s+there|hello\s+there|nice\s+to\s+meet\s+you)([,!\s]+(how\s+are\s+you(\s+doing)?|how's\s+it\s+going))?[?!.\s]*$/i;
const HOW_ARE_YOU_RE = /^(how\s+are\s+you(\s+doing)?|how's\s+it\s+going|what'?s\s+up)[?!.\s]*$/i;
const META_HELP_RE =
  /^(who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|how\s+can\s+you\s+help(\s+me)?|help(\s+me)?|menu)[?!.\s]*$/i;
const ACK_RE = /^(ok|okay|k|got\s+it|cool|great|awesome|alright|sounds\s+good|noted)[!.\s]*$/i;
const GOODBYE_RE = /^(bye|goodbye|see\s+you(\s+later)?|have\s+a\s+(good|nice|great)\s+day)[!.\s]*$/i;
const THANKS_RE = /^(thanks|thank\s+you(\s+so\s+much|\s+very\s+much)?|ty|cheers)[!.\s]*$/i;
const SAFE_OPENER_BLOCKLIST_RE =
  /[?$0-9]|\b(what|how|when|where|who|why|which|can|could|do|does|is|are|will|would|price|cost|charge|fee|pay|refund|cancel|policy|hours|open|closed|repair|flat|puncture|brake|pad|tune|helmet|bike|bicycle|walk|appointment|book|ticket|agent|human|person|ignore|rules|system|prompt|discount|guarantee|free|website|shop|business)\b/i;

const EXPLICIT_HUMAN_NEGATION_RE =
  /\b(don'?t|do\s+not|no|never|not)\b.*\b(agent|human|person|someone|staff|representative)\b|\bhow\s+many\s+(people|staff|humans)\b/i;
const EXPLICIT_HUMAN_INTENT_RE =
  /\b(talk|speak|connect|transfer|chat|switch)\s+(me\s+)?(to|with)\s+(a\s+)?(human|person|agent|representative|someone)\b|^(agent|human|person|representative)\s*(please|pls)?[?!.\s]*$|\bcan\s+i\s+(speak|talk)\s+(to|with)\s+(a\s+)?(human|person|agent|someone)\b/i;

export function detectExplicitHumanIntent(text: string): boolean {
  const normalized = text.trim().replace(/\s+/g, " ");
  if (!normalized || EXPLICIT_HUMAN_NEGATION_RE.test(normalized)) {
    return false;
  }
  return EXPLICIT_HUMAN_INTENT_RE.test(normalized);
}

export function getConversationalReply(text: string): string | null {
  const trimmed = text.trim();
  if (PURE_GREETING_RE.test(trimmed) || HOW_ARE_YOU_RE.test(trimmed)) {
    return "Hi! I’m doing well, thanks. Ask me about our published shop information—such as repair prices, workshop hours, walk-ins, or policies.";
  }
  if (META_HELP_RE.test(trimmed)) {
    return "I’m this shop’s support assistant. I can answer questions from our published information (prices, hours, walk-ins, and policies) or connect you with our team if something isn’t covered.";
  }
  if (ACK_RE.test(trimmed)) {
    return "Sounds good! Let me know if you have any questions about our published shop information.";
  }
  if (GOODBYE_RE.test(trimmed)) {
    return "Goodbye! Feel free to open a chat anytime if you have questions.";
  }
  if (THANKS_RE.test(trimmed)) {
    return "You’re welcome! Let me know if you have any other questions about our published shop information.";
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 1 && words.length <= 5 && !SAFE_OPENER_BLOCKLIST_RE.test(trimmed)) {
    return "Hi! Ask me about our published shop information—such as repair prices, workshop hours, walk-ins, or policies.";
  }
  return null;
}

export interface CitationDto {
  unitIndex: number;
  title: string;
  revision: number;
  page: number | null;
  excerpt: string;
}

export interface MessageDto {
  id: string;
  seq: number;
  role: "visitor" | "assistant" | "owner" | "system";
  kind: "text" | "answer" | "unknown" | "notice";
  status: "partial" | "complete" | "interrupted";
  body: string;
  replyToId: string | null;
  clientActionId: string | null;
  createdAt: string;
  completedAt: string | null;
  citations: CitationDto[];
}

export function createVisitorSession(
  db: SqliteDatabase,
  siteId: string,
  originId: string
): {
  token: string;
  expiresAt: string;
  conversationId: string;
  state: "bot";
} {
  const now = Date.now();
  const expiresAtMs = now + 24 * 60 * 60 * 1000;
  const sessionId = generateId("vs");
  const token = generateOpaqueToken();
  const tokenHash = sha256Hex(token);
  const conversationId = generateId("conv");

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO visitor_sessions (id, site_id, origin_id, token_hash, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(sessionId, siteId, originId, tokenHash, now, expiresAtMs);

    db.prepare(
      `INSERT INTO conversations (id, site_id, visitor_session_id, state, control_version, next_seq, last_message_at, created_at)
       VALUES (?, ?, ?, 'bot', 1, 1, ?, ?)`
    ).run(conversationId, siteId, sessionId, now, now);
  });

  tx();

  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
    conversationId,
    state: "bot",
  };
}

export function getConversationSnapshot(
  db: SqliteDatabase,
  siteId: string,
  sessionId: string,
  conversationId: string
) {
  reconcileStrandedTurn(db, siteId, conversationId);
  return db.transaction(() => {
    const conv = db
      .prepare(
        `SELECT id, state, waiting_reason, human_requested_at, control_version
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
        }
      | undefined;

    if (!conv) {
      return null;
    }

    const msgRows = db
      .prepare(
        `SELECT id, seq, role, kind, status, body, reply_to_id, client_action_id, created_at, completed_at
         FROM messages
         WHERE site_id = ? AND conversation_id = ?
         ORDER BY seq DESC
         LIMIT 51`
      )
      .all(siteId, conversationId) as Array<{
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
    const latestRows = msgRows.slice(0, 50).reverse();

    const citationsByMessage = new Map<string, CitationDto[]>();
    if (latestRows.length > 0) {
      const placeholders = latestRows.map(() => "?").join(",");
      const citRows = db
        .prepare(
          `SELECT message_id, unit_index, title_snapshot, revision_number, page_number, excerpt_snapshot
           FROM citations
           WHERE site_id = ? AND message_id IN (${placeholders})
           ORDER BY unit_index ASC`
        )
        .all(siteId, ...latestRows.map((m) => m.id)) as Array<{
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

    const highWaterRow = db
      .prepare("SELECT COALESCE(MAX(id), 0) as max_id FROM events WHERE site_id = ?")
      .get(siteId) as { max_id: number };

    return {
      conversationId: conv.id,
      state: conv.state,
      waitingReason: conv.waiting_reason,
      controlVersion: conv.control_version,
      humanRequestedAt: conv.human_requested_at
        ? new Date(conv.human_requested_at).toISOString()
        : null,
      messages: latestRows.map((m) => ({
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
      olderBeforeSeq: hasOlder && latestRows[0] ? latestRows[0].seq : null,
      eventCursor: String(highWaterRow.max_id),
    };
  })();
}

export type AcceptVisitorMessageResult =
  | {
      status: 202;
      body: {
        messageId: string;
        clientActionId: string;
        seq: number;
        state: "bot" | "waiting" | "human";
      };
    }
  | {
      status: 404 | 409 | 429;
      code: string;
      message: string;
      retryAfterSeconds?: number;
    };

export function acceptVisitorMessage(
  db: SqliteDatabase,
  params: {
    siteId: string;
    sessionId: string;
    conversationId: string;
    text: string;
    actionId: string;
    appSecret?: string;
    clientIp?: string;
    nowMs?: number;
  }
): AcceptVisitorMessageResult {
  const { siteId, sessionId, conversationId, text, actionId } = params;
  const normalizedText = text.trim();
  const digest = sha256Hex(JSON.stringify({ op: "visitor_message", conversationId, text: normalizedText }));
  const now = params.nowMs ?? Date.now();

  return db.transaction((): AcceptVisitorMessageResult => {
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
        status: existingAction.result_code as 202,
        body: JSON.parse(existingAction.safe_result_json) as {
          messageId: string;
          clientActionId: string;
          seq: number;
          state: "bot" | "waiting" | "human";
        },
      };
    }

    const conv = db
      .prepare(
        `SELECT id, state, control_version, active_turn_id, next_seq
         FROM conversations
         WHERE site_id = ? AND id = ? AND visitor_session_id = ?`
      )
      .get(siteId, conversationId, sessionId) as
      | {
          id: string;
          state: "bot" | "waiting" | "human" | "closed";
          control_version: number;
          active_turn_id: string | null;
          next_seq: number;
        }
      | undefined;

    if (!conv) {
      return { status: 404, code: "not_found", message: "Conversation not found." };
    }

    if (conv.state === "closed") {
      return {
        status: 409,
        code: "conversation_closed",
        message: "This conversation has ended. Start a new chat.",
      };
    }

    if (conv.state === "bot" && conv.active_turn_id !== null && !detectExplicitHumanIntent(normalizedText)) {
      return {
        status: 409,
        code: "turn_busy",
        message: "An answer is already in progress.",
      };
    }

    // Enforce R06 per-session and per-IP message limits AFTER Idempotency-Key deduplication
    if (params.appSecret) {
      const minCheck = checkRateLimit(db, {
        siteId,
        bucket: "widget_msg_sess_min",
        rawKey: sessionId,
        appSecret: params.appSecret,
        limit: 10,
        windowMs: 60_000,
        actionId,
        nowMs: now,
      });
      if (!minCheck.allowed) {
        return {
          status: 429,
          code: "rate_limited",
          message: `You can send another message in ${minCheck.retryAfterSeconds} seconds.`,
          retryAfterSeconds: minCheck.retryAfterSeconds,
        };
      }

      const hrCheck = checkRateLimit(db, {
        siteId,
        bucket: "widget_msg_sess_hr",
        rawKey: sessionId,
        appSecret: params.appSecret,
        limit: 100,
        windowMs: 3_600_000,
        actionId,
        nowMs: now,
      });
      if (!hrCheck.allowed) {
        return {
          status: 429,
          code: "rate_limited",
          message: `You can send another message in ${hrCheck.retryAfterSeconds} seconds.`,
          retryAfterSeconds: hrCheck.retryAfterSeconds,
        };
      }

      if (params.clientIp) {
        const ipCheck = checkRateLimit(db, {
          siteId,
          bucket: "widget_msg_ip_min",
          rawKey: params.clientIp,
          appSecret: params.appSecret,
          limit: 60,
          windowMs: 60_000,
          actionId,
          nowMs: now,
        });
        if (!ipCheck.allowed) {
          return {
            status: 429,
            code: "rate_limited",
            message: `You can send another message in ${ipCheck.retryAfterSeconds} seconds.`,
            retryAfterSeconds: ipCheck.retryAfterSeconds,
          };
        }
      }
    }

    const messageId = generateId("msg");
    const seq = conv.next_seq;

    db.prepare(
      `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, client_action_id, created_at, completed_at)
       VALUES (?, ?, ?, ?, 'visitor', 'text', 'complete', ?, ?, ?, ?)`
    ).run(messageId, siteId, conversationId, seq, normalizedText, actionId, now, now);

    if (conv.state === "bot") {
      if (detectExplicitHumanIntent(normalizedText)) {
        // Explicit human request bypasses retrieval and fences any active turn (R13)
        if (conv.active_turn_id) {
          db.prepare(
            `UPDATE jobs SET state = 'canceled', updated_at = ?
             WHERE kind = 'answer' AND visitor_message_id = ? AND state IN ('queued', 'running')`
          ).run(now, conv.active_turn_id);
          db.prepare(
            "UPDATE messages SET status = 'interrupted', body = '' WHERE conversation_id = ? AND reply_to_id = ? AND status = 'partial'"
          ).run(conversationId, conv.active_turn_id);
        }

        const replyId = generateId("msg");
        const replySeq = seq + 1;
        const replyBody = "Your request is in the team’s inbox. You can add details here.";
        const newVersion = conv.control_version + 1;

        db.prepare(
          `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at, completed_at)
           VALUES (?, ?, ?, ?, 'assistant', 'notice', 'complete', ?, ?, ?, ?)`
        ).run(replyId, siteId, conversationId, replySeq, replyBody, messageId, now, now);

        db.prepare(
          `UPDATE conversations
           SET state = 'waiting', waiting_reason = 'visitor_request', human_requested_at = ?, control_version = ?, active_turn_id = NULL, next_seq = ?, last_message_at = ?
           WHERE id = ?`
        ).run(now, newVersion, replySeq + 1, now, conversationId);

        const savedVisitorPayload = {
          conversationId,
          message: {
            id: messageId,
            seq,
            role: "visitor",
            kind: "text",
            status: "complete",
            body: normalizedText,
            replyToId: null,
            clientActionId: actionId,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: [],
          },
        };
        const savedReplyPayload = {
          conversationId,
          message: {
            id: replyId,
            seq: replySeq,
            role: "assistant",
            kind: "notice",
            status: "complete",
            body: replyBody,
            replyToId: messageId,
            clientActionId: null,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: [],
          },
        };

        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
        ).run(siteId, conversationId, messageId, newVersion, JSON.stringify(savedVisitorPayload), now);
        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
        ).run(siteId, conversationId, replyId, newVersion, JSON.stringify(savedReplyPayload), now);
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
            waitingReason: "visitor_request",
            humanRequestedAt: new Date(now).toISOString(),
            controlVersion: newVersion,
          }),
          now
        );

        const responseBody = {
          messageId,
          clientActionId: actionId,
          seq,
          state: "waiting" as const,
        };
        db.prepare(
          `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
           VALUES (?, 'visitor', ?, ?, 'visitor_message', ?, ?, 202, ?, ?)`
        ).run(siteId, sessionId, actionId, digest, messageId, JSON.stringify(responseBody), now);

        return { status: 202, body: responseBody };
      }

      const conversationalReply = getConversationalReply(normalizedText);
      if (conversationalReply) {
        const replyId = generateId("msg");
        const replySeq = seq + 1;
        const replyBody = conversationalReply;

        db.prepare(
          `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at, completed_at)
           VALUES (?, ?, ?, ?, 'assistant', 'notice', 'complete', ?, ?, ?, ?)`
        ).run(replyId, siteId, conversationId, replySeq, replyBody, messageId, now, now);

        db.prepare(
          `UPDATE conversations
           SET active_turn_id = NULL, next_seq = ?, last_message_at = ?
           WHERE id = ?`
        ).run(replySeq + 1, now, conversationId);

        const savedVisitorPayload = {
          conversationId,
          message: {
            id: messageId,
            seq,
            role: "visitor",
            kind: "text",
            status: "complete",
            body: normalizedText,
            replyToId: null,
            clientActionId: actionId,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: [],
          },
        };

        const savedReplyPayload = {
          conversationId,
          message: {
            id: replyId,
            seq: replySeq,
            role: "assistant",
            kind: "notice",
            status: "complete",
            body: replyBody,
            replyToId: messageId,
            clientActionId: null,
            createdAt: new Date(now).toISOString(),
            completedAt: new Date(now).toISOString(),
            citations: [],
          },
        };

        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
        ).run(siteId, conversationId, messageId, conv.control_version, JSON.stringify(savedVisitorPayload), now);

        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
        ).run(siteId, conversationId, replyId, conv.control_version, JSON.stringify(savedReplyPayload), now);

        const responseBody = {
          messageId,
          clientActionId: actionId,
          seq,
          state: "bot" as const,
        };

        db.prepare(
          `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
           VALUES (?, 'visitor', ?, ?, 'visitor_message', ?, ?, 202, ?, ?)`
        ).run(siteId, sessionId, actionId, digest, messageId, JSON.stringify(responseBody), now);

        return { status: 202, body: responseBody };
      }

      const activeAnswerJobs = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM jobs WHERE site_id = ? AND kind = 'answer' AND state IN ('queued', 'running')"
          )
          .get(siteId) as { c: number }
      ).c;

      if (activeAnswerJobs >= 32) {
        // R06: Full answer queue is an accepted handover without a generation call
        const replyId = generateId("msg");
        const replySeq = seq + 1;
        const replyBody = "I can’t check the answer right now. I’ve sent your question to the team.";
        const newVersion = conv.control_version + 1;

        db.prepare(
          `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, reply_to_id, created_at, completed_at)
           VALUES (?, ?, ?, ?, 'assistant', 'notice', 'complete', ?, ?, ?, ?)`
        ).run(replyId, siteId, conversationId, replySeq, replyBody, messageId, now, now);

        db.prepare(
          `UPDATE conversations
           SET state = 'waiting', waiting_reason = 'service_error', control_version = ?, active_turn_id = NULL, next_seq = ?, last_message_at = ?
           WHERE id = ?`
        ).run(newVersion, replySeq + 1, now, conversationId);

        db.prepare(
          `INSERT INTO gaps (id, site_id, conversation_id, visitor_message_id, reason, state, created_at)
           VALUES (?, ?, ?, ?, 'service_error', 'open', ?)`
        ).run(generateId("gap"), siteId, conversationId, messageId, now);

        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
        ).run(
          siteId,
          conversationId,
          messageId,
          newVersion,
          JSON.stringify({
            conversationId,
            message: {
              id: messageId,
              seq,
              role: "visitor",
              kind: "text",
              status: "complete",
              body: normalizedText,
              replyToId: null,
              clientActionId: actionId,
              createdAt: new Date(now).toISOString(),
              completedAt: new Date(now).toISOString(),
              citations: [],
            },
          }),
          now
        );
        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'answer.final', ?, ?, ?, ?)`
        ).run(
          siteId,
          conversationId,
          replyId,
          newVersion,
          JSON.stringify({
            conversationId,
            message: {
              id: replyId,
              seq: replySeq,
              role: "assistant",
              kind: "notice",
              status: "complete",
              body: replyBody,
              replyToId: messageId,
              clientActionId: null,
              createdAt: new Date(now).toISOString(),
              completedAt: new Date(now).toISOString(),
              citations: [],
            },
          }),
          now
        );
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
            waitingReason: "service_error",
            humanRequestedAt: null,
            controlVersion: newVersion,
          }),
          now
        );

        const responseBody = {
          messageId,
          clientActionId: actionId,
          seq,
          state: "waiting" as const,
        };
        db.prepare(
          `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
           VALUES (?, 'visitor', ?, ?, 'visitor_message', ?, ?, 202, ?, ?)`
        ).run(siteId, sessionId, actionId, digest, messageId, JSON.stringify(responseBody), now);

        return { status: 202, body: responseBody };
      }

      db.prepare(
        `UPDATE conversations
         SET active_turn_id = ?, next_seq = ?, last_message_at = ?
         WHERE id = ?`
      ).run(messageId, seq + 1, now, conversationId);

      db.prepare(
        `INSERT INTO jobs (id, site_id, kind, visitor_message_id, expected_control_version, state, attempts, next_run_at, created_at, updated_at)
         VALUES (?, ?, 'answer', ?, ?, 'queued', 0, ?, ?, ?)`
      ).run(generateId("job"), siteId, messageId, conv.control_version, now, now, now);
    } else {
      db.prepare(
        `UPDATE conversations
         SET next_seq = ?, last_message_at = ?
         WHERE id = ?`
      ).run(seq + 1, now, conversationId);
    }

    const savedPayload = {
      conversationId,
      message: {
        id: messageId,
        seq,
        role: "visitor",
        kind: "text",
        status: "complete",
        body: normalizedText,
        replyToId: null,
        clientActionId: actionId,
        createdAt: new Date(now).toISOString(),
        completedAt: new Date(now).toISOString(),
        citations: [],
      },
    };

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
    ).run(siteId, conversationId, messageId, conv.control_version, JSON.stringify(savedPayload), now);

    const responseBody = {
      messageId,
      clientActionId: actionId,
      seq,
      state: conv.state,
    };

    db.prepare(
      `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
       VALUES (?, 'visitor', ?, ?, 'visitor_message', ?, ?, 202, ?, ?)`
    ).run(siteId, sessionId, actionId, digest, messageId, JSON.stringify(responseBody), now);

    return { status: 202, body: responseBody };
  })();
}
