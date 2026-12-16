import type { SqliteDatabase } from "@/server/db/connection";
import { generateId, sha256Hex } from "@/server/security/crypto";
import type { CitationDto, MessageDto } from "@/server/widget/service";

export function escapeFtsLiteralQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '""'))
    .filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"`).join(" ");
}

function getTimezoneOffsetMs(utcMs: number, timeZone: string): number {
  const d = new Date(utcMs);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const year = Number(map.get("year"));
  const month = Number(map.get("month"));
  const day = Number(map.get("day"));
  const hour = Number(map.get("hour")) % 24;
  const minute = Number(map.get("minute"));
  const second = Number(map.get("second"));

  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  return asUtc - utcMs;
}

export function localMidnightUtcMs(calendarDate: string, timeZone: string): number {
  const [y, m, d] = calendarDate.split("-").map(Number);
  const approxUtc = Date.UTC(y!, m! - 1, d!, 0, 0, 0);
  const offset1 = getTimezoneOffsetMs(approxUtc, timeZone);
  const candidate = approxUtc - offset1;
  const offset2 = getTimezoneOffsetMs(candidate, timeZone);
  return approxUtc - offset2;
}

export function nextCalendarDate(calendarDate: string): string {
  const [y, m, d] = calendarDate.split("-").map(Number);
  const next = new Date(Date.UTC(y!, m! - 1, d! + 1));
  return next.toISOString().slice(0, 10);
}

export function getLocalCalendarDate(utcMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(utcMs));
  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get("year")}-${map.get("month")}-${map.get("day")}`;
}

export function searchConversations(
  db: SqliteDatabase,
  params: {
    siteId: string;
    siteTimezone: string;
    q?: string;
    state?: "all" | "waiting" | "bot" | "human" | "closed";
    from?: string;
    to?: string;
    cursor?: string;
  }
) {
  const stateFilter = params.state ?? "waiting";
  const ftsQuery = params.q ? escapeFtsLiteralQuery(params.q) : null;

  const where: string[] = [
    "c.site_id = ?",
    "(EXISTS (SELECT 1 FROM messages m0 WHERE m0.conversation_id = c.id) OR c.human_requested_at IS NOT NULL)",
  ];
  const args: unknown[] = [params.siteId];

  if (stateFilter !== "all") {
    where.push("c.state = ?");
    args.push(stateFilter);
  }
  if (params.from) {
    where.push("c.last_message_at >= ?");
    args.push(localMidnightUtcMs(params.from, params.siteTimezone));
  }
  if (params.to) {
    where.push("c.last_message_at < ?");
    args.push(localMidnightUtcMs(nextCalendarDate(params.to), params.siteTimezone));
  }
  if (params.cursor) {
    const [tsStr, idStr] = params.cursor.split(":");
    const ts = Number(tsStr);
    if (Number.isFinite(ts) && idStr) {
      where.push("(c.last_message_at < ? OR (c.last_message_at = ? AND c.id < ?))");
      args.push(ts, ts, idStr);
    }
  }

  let sql: string;
  if (ftsQuery) {
    where.push("messages_fts MATCH ?");
    args.push(ftsQuery);
    sql = `
      SELECT c.id, c.state, c.waiting_reason, c.human_requested_at, c.control_version, c.last_message_at,
             (SELECT body FROM messages lm WHERE lm.conversation_id = c.id ORDER BY lm.seq DESC LIMIT 1) as last_body,
             MAX(m.id) as matched_message_id,
             MAX(m.body) as matched_body
      FROM conversations c
      JOIN messages m ON m.conversation_id = c.id AND m.site_id = c.site_id
      JOIN messages_fts ON messages_fts.rowid = m.rowid
      WHERE ${where.join(" AND ")}
      GROUP BY c.id
      ORDER BY c.last_message_at DESC, c.id DESC
      LIMIT 51
    `;
  } else {
    sql = `
      SELECT c.id, c.state, c.waiting_reason, c.human_requested_at, c.control_version, c.last_message_at,
             (SELECT body FROM messages lm WHERE lm.conversation_id = c.id ORDER BY lm.seq DESC LIMIT 1) as last_body,
             NULL as matched_message_id,
             NULL as matched_body
      FROM conversations c
      WHERE ${where.join(" AND ")}
      ORDER BY c.last_message_at DESC, c.id DESC
      LIMIT 51
    `;
  }

  const rows = db.prepare(sql).all(...args) as Array<{
    id: string;
    state: "bot" | "waiting" | "human" | "closed";
    waiting_reason: string | null;
    human_requested_at: number | null;
    control_version: number;
    last_message_at: number;
    last_body: string | null;
    matched_message_id: string | null;
    matched_body: string | null;
  }>;

  const hasMore = rows.length > 50;
  const page = rows.slice(0, 50);
  const lastRow = page[page.length - 1];
  const nextCursor = hasMore && lastRow ? `${lastRow.last_message_at}:${lastRow.id}` : null;

  const countsRow = db
    .prepare(
      `SELECT
         SUM(CASE WHEN state = 'waiting' THEN 1 ELSE 0 END) as waiting,
         SUM(CASE WHEN state = 'bot' THEN 1 ELSE 0 END) as bot,
         SUM(CASE WHEN state = 'human' THEN 1 ELSE 0 END) as human,
         SUM(CASE WHEN state = 'closed' THEN 1 ELSE 0 END) as closed,
         COUNT(*) as total
       FROM conversations c
       WHERE c.site_id = ?
         AND (EXISTS (SELECT 1 FROM messages m0 WHERE m0.conversation_id = c.id) OR c.human_requested_at IS NOT NULL)`
    )
    .get(params.siteId) as {
    waiting: number | null;
    bot: number | null;
    human: number | null;
    closed: number | null;
    total: number | null;
  };

  const highWater = db
    .prepare("SELECT COALESCE(MAX(id), 0) as max_id FROM events WHERE site_id = ?")
    .get(params.siteId) as { max_id: number };

  return {
    conversations: page.map((r) => ({
      id: r.id,
      state: r.state,
      waitingReason: r.waiting_reason,
      humanRequestedAt: r.human_requested_at ? new Date(r.human_requested_at).toISOString() : null,
      controlVersion: r.control_version,
      lastMessageAt: new Date(r.last_message_at).toISOString(),
      excerpt: (r.matched_body ?? r.last_body ?? "").slice(0, 180),
      matchedMessageId: r.matched_message_id,
    })),
    queueCounts: {
      waiting: countsRow.waiting ?? 0,
      bot: countsRow.bot ?? 0,
      human: countsRow.human ?? 0,
      closed: countsRow.closed ?? 0,
      all: countsRow.total ?? 0,
    },
    nextCursor,
    eventCursor: String(highWater.max_id),
  };
}

export function getOwnerConversationDetail(
  db: SqliteDatabase,
  params: {
    siteId: string;
    conversationId: string;
    beforeSeq?: number;
    aroundMessageId?: string;
  }
) {
  return db.transaction(() => {
    const conv = db
      .prepare(
        `SELECT id, state, waiting_reason, human_requested_at, control_version, active_turn_id, last_message_at, closed_at
         FROM conversations WHERE site_id = ? AND id = ?`
      )
      .get(params.siteId, params.conversationId) as
      | {
          id: string;
          state: "bot" | "waiting" | "human" | "closed";
          waiting_reason: string | null;
          human_requested_at: number | null;
          control_version: number;
          active_turn_id: string | null;
          last_message_at: number;
          closed_at: number | null;
        }
      | undefined;

    if (!conv) return null;

    let msgRows: Array<{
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
    let hasOlder = false;

    if (params.aroundMessageId) {
      const target = db
        .prepare("SELECT seq FROM messages WHERE site_id = ? AND conversation_id = ? AND id = ?")
        .get(params.siteId, params.conversationId, params.aroundMessageId) as
        | { seq: number }
        | undefined;
      const centerSeq = target?.seq ?? 0;
      const rows = db
        .prepare(
          `SELECT id, seq, role, kind, status, body, reply_to_id, client_action_id, created_at, completed_at
           FROM messages
           WHERE site_id = ? AND conversation_id = ? AND seq BETWEEN ? AND ?
           ORDER BY seq ASC`
        )
        .all(params.siteId, params.conversationId, Math.max(1, centerSeq - 25), centerSeq + 25) as typeof msgRows;
      msgRows = rows;
      hasOlder = (msgRows[0]?.seq ?? 1) > 1;
    } else if (params.beforeSeq) {
      const rows = db
        .prepare(
          `SELECT id, seq, role, kind, status, body, reply_to_id, client_action_id, created_at, completed_at
           FROM messages
           WHERE site_id = ? AND conversation_id = ? AND seq < ?
           ORDER BY seq DESC
           LIMIT 51`
        )
        .all(params.siteId, params.conversationId, params.beforeSeq) as typeof msgRows;
      hasOlder = rows.length > 50;
      msgRows = rows.slice(0, 50).reverse();
    } else {
      const rows = db
        .prepare(
          `SELECT id, seq, role, kind, status, body, reply_to_id, client_action_id, created_at, completed_at
           FROM messages
           WHERE site_id = ? AND conversation_id = ?
           ORDER BY seq DESC
           LIMIT 51`
        )
        .all(params.siteId, params.conversationId) as typeof msgRows;
      hasOlder = rows.length > 50;
      msgRows = rows.slice(0, 50).reverse();
    }

    const citationsByMessage = new Map<string, CitationDto[]>();
    if (msgRows.length > 0) {
      const placeholders = msgRows.map(() => "?").join(",");
      const citRows = db
        .prepare(
          `SELECT message_id, unit_index, title_snapshot, revision_number, page_number, excerpt_snapshot
           FROM citations
           WHERE site_id = ? AND message_id IN (${placeholders})
           ORDER BY unit_index ASC`
        )
        .all(params.siteId, ...msgRows.map((m) => m.id)) as Array<{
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

    const gaps = db
      .prepare(
        `SELECT id, visitor_message_id, reason, state, created_at, resolved_at, resolution_article_id
         FROM gaps WHERE site_id = ? AND conversation_id = ?`
      )
      .all(params.siteId, params.conversationId) as Array<{
      id: string;
      visitor_message_id: string;
      reason: string;
      state: string;
      created_at: number;
      resolved_at: number | null;
      resolution_article_id: string | null;
    }>;

    const highWater = db
      .prepare("SELECT COALESCE(MAX(id), 0) as max_id FROM events WHERE site_id = ?")
      .get(params.siteId) as { max_id: number };

    return {
      conversationId: conv.id,
      state: conv.state,
      waitingReason: conv.waiting_reason,
      humanRequestedAt: conv.human_requested_at ? new Date(conv.human_requested_at).toISOString() : null,
      controlVersion: conv.control_version,
      activeTurnId: conv.active_turn_id,
      closedAt: conv.closed_at ? new Date(conv.closed_at).toISOString() : null,
      messages: msgRows.map((m) => ({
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
      gaps: gaps.map((g) => ({
        id: g.id,
        visitorMessageId: g.visitor_message_id,
        reason: g.reason,
        state: g.state,
        createdAt: new Date(g.created_at).toISOString(),
        resolvedAt: g.resolved_at ? new Date(g.resolved_at).toISOString() : null,
        resolutionArticleId: g.resolution_article_id,
      })),
      hasOlder,
      olderBeforeSeq: hasOlder && msgRows[0] ? msgRows[0].seq : null,
      eventCursor: String(highWater.max_id),
    };
  })();
}

type ControlResult =
  | { status: 200; body: { conversationId: string; state: "bot" | "human" | "closed"; controlVersion: number } }
  | { status: 404 | 409; code: string; message: string };

export function controlConversation(
  db: SqliteDatabase,
  params: {
    siteId: string;
    ownerId: string;
    conversationId: string;
    action: "take" | "return" | "close";
    expectedControlVersion: number;
    actionId: string;
  }
): ControlResult {
  const { siteId, ownerId, conversationId, action, expectedControlVersion, actionId } = params;
  const digest = sha256Hex(
    JSON.stringify({ op: "owner_control", conversationId, action, expectedControlVersion })
  );
  const now = Date.now();

  return db.transaction((): ControlResult => {
    const existingAction = db
      .prepare(
        `SELECT request_digest, result_code, safe_result_json
         FROM actions
         WHERE site_id = ? AND principal_type = 'owner' AND principal_id = ? AND action_id = ?`
      )
      .get(siteId, ownerId, actionId) as
      | { request_digest: string; result_code: number; safe_result_json: string }
      | undefined;

    if (existingAction) {
      if (existingAction.request_digest !== digest) {
        return { status: 409, code: "idempotency_conflict", message: "Idempotency-Key conflict." };
      }
      return { status: 200, body: JSON.parse(existingAction.safe_result_json) };
    }

    const conv = db
      .prepare(
        `SELECT id, state, control_version, active_turn_id, next_seq
         FROM conversations WHERE site_id = ? AND id = ?`
      )
      .get(siteId, conversationId) as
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
    if (conv.control_version !== expectedControlVersion) {
      return {
        status: 409,
        code: "version_conflict",
        message: "Conversation state changed in another tab.",
      };
    }

    let nextState: "bot" | "human" | "closed";
    let noticeText: string;

    if (action === "take") {
      if (conv.state !== "bot" && conv.state !== "waiting") {
        return { status: 409, code: "invalid_transition", message: "Cannot take over in current state." };
      }
      nextState = "human";
      noticeText = "A team member has joined.";
    } else if (action === "return") {
      if (conv.state !== "human") {
        return { status: 409, code: "invalid_transition", message: "Conversation is not in human mode." };
      }
      nextState = "bot";
      noticeText = "The AI assistant will answer your next question.";
    } else {
      if (conv.state === "closed") {
        return { status: 409, code: "invalid_transition", message: "Conversation is already closed." };
      }
      nextState = "closed";
      noticeText = "This conversation has ended.";
    }

    // Fence unfinished AI work on take or close (R13, R14)
    if ((action === "take" || action === "close") && conv.active_turn_id) {
      db.prepare(
        `UPDATE jobs SET state = 'canceled', updated_at = ?
         WHERE kind = 'answer' AND visitor_message_id = ? AND state IN ('queued', 'running')`
      ).run(now, conv.active_turn_id);

      const partial = db
        .prepare("SELECT id FROM messages WHERE conversation_id = ? AND reply_to_id = ? AND status = 'partial'")
        .get(conversationId, conv.active_turn_id) as { id: string } | undefined;
      if (partial) {
        db.prepare("UPDATE messages SET status = 'interrupted', body = '' WHERE id = ?").run(partial.id);
        db.prepare(
          `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
           VALUES (?, ?, 'both', 'answer.withdrawn', ?, ?, ?, ?)`
        ).run(
          siteId,
          conversationId,
          partial.id,
          conv.control_version,
          JSON.stringify({ conversationId, messageId: partial.id }),
          now
        );
      }
    }

    const newVersion = conv.control_version + 1;
    const noticeId = generateId("msg");
    const seq = conv.next_seq;

    db.prepare(
      `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at, completed_at)
       VALUES (?, ?, ?, ?, 'system', 'notice', 'complete', ?, ?, ?)`
    ).run(noticeId, siteId, conversationId, seq, noticeText, now, now);

    db.prepare(
      `UPDATE conversations
       SET state = ?,
           waiting_reason = NULL,
           human_requested_at = NULL,
           control_version = ?,
           active_turn_id = NULL,
           next_seq = ?,
           last_message_at = ?,
           closed_at = CASE WHEN ? = 'closed' THEN ? ELSE closed_at END
       WHERE id = ?`
    ).run(nextState, newVersion, seq + 1, now, nextState, now, conversationId);

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
    ).run(
      siteId,
      conversationId,
      noticeId,
      newVersion,
      JSON.stringify({
        conversationId,
        message: {
          id: noticeId,
          seq,
          role: "system",
          kind: "notice",
          status: "complete",
          body: noticeText,
          replyToId: null,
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
        state: nextState,
        waitingReason: null,
        humanRequestedAt: null,
        controlVersion: newVersion,
      }),
      now
    );

    const responseBody = {
      conversationId,
      state: nextState,
      controlVersion: newVersion,
    };

    db.prepare(
      `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
       VALUES (?, 'owner', ?, ?, 'owner_control', ?, ?, 200, ?, ?)`
    ).run(siteId, ownerId, actionId, digest, conversationId, JSON.stringify(responseBody), now);

    return { status: 200, body: responseBody };
  })();
}

type SendOwnerMsgResult =
  | { status: 201; body: { message: MessageDto } }
  | { status: 404 | 409; code: string; message: string };

export function sendOwnerMessage(
  db: SqliteDatabase,
  params: {
    siteId: string;
    ownerId: string;
    conversationId: string;
    text: string;
    expectedControlVersion: number;
    actionId: string;
  }
): SendOwnerMsgResult {
  const { siteId, ownerId, conversationId, text, expectedControlVersion, actionId } = params;
  const normalizedText = text.trim();
  const digest = sha256Hex(
    JSON.stringify({ op: "owner_message", conversationId, text: normalizedText, expectedControlVersion })
  );
  const now = Date.now();

  return db.transaction((): SendOwnerMsgResult => {
    const existingAction = db
      .prepare(
        `SELECT request_digest, result_code, safe_result_json
         FROM actions
         WHERE site_id = ? AND principal_type = 'owner' AND principal_id = ? AND action_id = ?`
      )
      .get(siteId, ownerId, actionId) as
      | { request_digest: string; result_code: number; safe_result_json: string }
      | undefined;

    if (existingAction) {
      if (existingAction.request_digest !== digest) {
        return { status: 409, code: "idempotency_conflict", message: "Idempotency-Key conflict." };
      }
      return { status: 201, body: JSON.parse(existingAction.safe_result_json) };
    }

    const conv = db
      .prepare("SELECT id, state, control_version, next_seq FROM conversations WHERE site_id = ? AND id = ?")
      .get(siteId, conversationId) as
      | { id: string; state: string; control_version: number; next_seq: number }
      | undefined;

    if (!conv) {
      return { status: 404, code: "not_found", message: "Conversation not found." };
    }
    if (conv.control_version !== expectedControlVersion) {
      return {
        status: 409,
        code: "version_conflict",
        message: "Conversation state changed in another tab.",
      };
    }
    if (conv.state !== "human") {
      return {
        status: 409,
        code: "human_control_required",
        message: "Take over the conversation before sending a reply.",
      };
    }

    const messageId = generateId("msg");
    const seq = conv.next_seq;

    db.prepare(
      `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, sender_owner_id, client_action_id, created_at, completed_at)
       VALUES (?, ?, ?, ?, 'owner', 'text', 'complete', ?, ?, ?, ?, ?)`
    ).run(messageId, siteId, conversationId, seq, normalizedText, ownerId, actionId, now, now);

    db.prepare("UPDATE conversations SET next_seq = ?, last_message_at = ? WHERE id = ?").run(
      seq + 1,
      now,
      conversationId
    );

    const messageDto: MessageDto = {
      id: messageId,
      seq,
      role: "owner",
      kind: "text",
      status: "complete",
      body: normalizedText,
      replyToId: null,
      clientActionId: actionId,
      createdAt: new Date(now).toISOString(),
      completedAt: new Date(now).toISOString(),
      citations: [],
    };

    db.prepare(
      `INSERT INTO events (site_id, conversation_id, audience, type, message_id, control_version, payload_json, created_at)
       VALUES (?, ?, 'both', 'message.saved', ?, ?, ?, ?)`
    ).run(siteId, conversationId, messageId, conv.control_version, JSON.stringify({ conversationId, message: messageDto }), now);

    const responseBody = { message: messageDto };
    db.prepare(
      `INSERT INTO actions (site_id, principal_type, principal_id, action_id, operation, request_digest, resource_id, result_code, safe_result_json, created_at)
       VALUES (?, 'owner', ?, ?, 'owner_message', ?, ?, 201, ?, ?)`
    ).run(siteId, ownerId, actionId, digest, messageId, JSON.stringify(responseBody), now);

    return { status: 201, body: responseBody };
  })();
}
