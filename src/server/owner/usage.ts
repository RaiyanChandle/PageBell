import type { SqliteDatabase } from "@/server/db/connection";
import {
  getLocalCalendarDate,
  localMidnightUtcMs,
  nextCalendarDate,
} from "@/server/owner/conversations";

export function getUsageSummary(
  db: SqliteDatabase,
  params: {
    siteId: string;
    siteTimezone: string;
    from?: string;
    to?: string;
    nowMs?: number;
  }
) {
  const now = params.nowMs ?? Date.now();
  const today = getLocalCalendarDate(now, params.siteTimezone);
  const to = params.to ?? today;
  const from =
    params.from ??
    (() => {
      const [y, m, d] = today.split("-").map(Number);
      return new Date(Date.UTC(y!, m! - 1, d! - 6)).toISOString().slice(0, 10);
    })();

  const startUtc = localMidnightUtcMs(from, params.siteTimezone);
  const endUtc = localMidnightUtcMs(nextCalendarDate(to), params.siteTimezone);

  const msgCounts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN role = 'visitor' AND kind = 'text' AND status = 'complete' THEN 1 ELSE 0 END) as visitor_count,
         SUM(CASE WHEN role = 'assistant' AND kind IN ('answer', 'unknown') AND status = 'complete' THEN 1 ELSE 0 END) as assistant_count,
         SUM(CASE WHEN role = 'owner' AND kind = 'text' AND status = 'complete' THEN 1 ELSE 0 END) as owner_count
       FROM messages
       WHERE site_id = ? AND created_at >= ? AND created_at < ?`
    )
    .get(params.siteId, startUtc, endUtc) as {
    visitor_count: number | null;
    assistant_count: number | null;
    owner_count: number | null;
  };

  const callStats = db
    .prepare(
      `SELECT
         COUNT(*) as total_calls,
         SUM(CASE WHEN usage_state = 'complete' THEN 1 ELSE 0 END) as complete_calls,
         SUM(CASE WHEN usage_state != 'complete' THEN 1 ELSE 0 END) as incomplete_calls,
         SUM(COALESCE(input_tokens, 0)) as input_tokens,
         SUM(COALESCE(cached_tokens, 0)) as cached_tokens,
         SUM(COALESCE(output_tokens, 0)) as output_tokens,
         SUM(COALESCE(thought_tokens, 0)) as thought_tokens,
         SUM(COALESCE(total_tokens, 0)) as total_tokens,
         SUM(COALESCE(estimated_usd_nanos, 0)) as estimated_usd_nanos
       FROM model_calls
       WHERE site_id = ? AND started_at >= ? AND started_at < ?`
    )
    .get(params.siteId, startUtc, endUtc) as {
    total_calls: number;
    complete_calls: number | null;
    incomplete_calls: number | null;
    input_tokens: number | null;
    cached_tokens: number | null;
    output_tokens: number | null;
    thought_tokens: number | null;
    total_tokens: number | null;
    estimated_usd_nanos: number | null;
  };

  const gapStats = db
    .prepare(
      `SELECT
         SUM(CASE WHEN reason = 'knowledge_gap' AND state = 'open' THEN 1 ELSE 0 END) as kg_open,
         SUM(CASE WHEN reason = 'knowledge_gap' AND state = 'resolved' THEN 1 ELSE 0 END) as kg_resolved,
         SUM(CASE WHEN reason = 'service_error' AND state = 'open' THEN 1 ELSE 0 END) as se_open,
         SUM(CASE WHEN reason = 'service_error' AND state = 'resolved' THEN 1 ELSE 0 END) as se_resolved
       FROM gaps
       WHERE site_id = ? AND created_at >= ? AND created_at < ?`
    )
    .get(params.siteId, startUtc, endUtc) as {
    kg_open: number | null;
    kg_resolved: number | null;
    se_open: number | null;
    se_resolved: number | null;
  };

  const totalCalls = callStats.total_calls ?? 0;
  const completeCalls = callStats.complete_calls ?? 0;
  const incompleteCalls = callStats.incomplete_calls ?? 0;

  return {
    range: { from, to, timezone: params.siteTimezone },
    messages: {
      visitor: msgCounts.visitor_count ?? 0,
      assistant: msgCounts.assistant_count ?? 0,
      owner: msgCounts.owner_count ?? 0,
    },
    modelCalls: {
      total: totalCalls,
      complete: completeCalls,
      incomplete: incompleteCalls,
    },
    tokens: {
      input: callStats.input_tokens ?? 0,
      cached: callStats.cached_tokens ?? 0,
      output: callStats.output_tokens ?? 0,
      thought: callStats.thought_tokens ?? 0,
      total: callStats.total_tokens ?? 0,
    },
    estimatedUsdNanos:
      totalCalls > 0 && completeCalls === 0 ? null : (callStats.estimated_usd_nanos ?? 0),
    gaps: {
      knowledgeOpen: gapStats.kg_open ?? 0,
      knowledgeResolved: gapStats.kg_resolved ?? 0,
      serviceOpen: gapStats.se_open ?? 0,
      serviceResolved: gapStats.se_resolved ?? 0,
    },
  };
}

export function searchGaps(
  db: SqliteDatabase,
  params: {
    siteId: string;
    siteTimezone: string;
    state?: "all" | "open" | "resolved";
    reason?: "all" | "knowledge_gap" | "service_error";
    q?: string;
    from?: string;
    to?: string;
    cursor?: string;
  }
) {
  const where: string[] = ["g.site_id = ?"];
  const args: unknown[] = [params.siteId];

  if (params.state && params.state !== "all") {
    where.push("g.state = ?");
    args.push(params.state);
  }
  if (params.reason && params.reason !== "all") {
    where.push("g.reason = ?");
    args.push(params.reason);
  }
  if (params.q && params.q.trim()) {
    where.push("LOWER(m.body) LIKE ?");
    args.push(`%${params.q.trim().toLowerCase()}%`);
  }
  if (params.from) {
    where.push("g.created_at >= ?");
    args.push(localMidnightUtcMs(params.from, params.siteTimezone));
  }
  if (params.to) {
    where.push("g.created_at < ?");
    args.push(localMidnightUtcMs(nextCalendarDate(params.to), params.siteTimezone));
  }
  if (params.cursor) {
    const [tsStr, idStr] = params.cursor.split(":");
    const ts = Number(tsStr);
    if (Number.isFinite(ts) && idStr) {
      where.push("(g.created_at < ? OR (g.created_at = ? AND g.id < ?))");
      args.push(ts, ts, idStr);
    }
  }

  const rows = db
    .prepare(
      `SELECT g.id, g.conversation_id, g.visitor_message_id, g.reason, g.state, g.created_at, g.resolved_at, g.resolution_article_id,
              m.body as question_text
       FROM gaps g
       JOIN messages m ON m.site_id = g.site_id AND m.id = g.visitor_message_id
       WHERE ${where.join(" AND ")}
       ORDER BY g.created_at DESC, g.id DESC
       LIMIT 51`
    )
    .all(...args) as Array<{
    id: string;
    conversation_id: string;
    visitor_message_id: string;
    reason: "knowledge_gap" | "service_error";
    state: "open" | "resolved";
    created_at: number;
    resolved_at: number | null;
    resolution_article_id: string | null;
    question_text: string;
  }>;

  const hasMore = rows.length > 50;
  const page = rows.slice(0, 50);
  const last = page[page.length - 1];

  return {
    gaps: page.map((r) => ({
      id: r.id,
      conversationId: r.conversation_id,
      visitorMessageId: r.visitor_message_id,
      questionText: r.question_text,
      reason: r.reason,
      state: r.state,
      localDate: getLocalCalendarDate(r.created_at, params.siteTimezone),
      createdAt: new Date(r.created_at).toISOString(),
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      resolutionArticleId: r.resolution_article_id,
    })),
    nextCursor: hasMore && last ? `${last.created_at}:${last.id}` : null,
  };
}

type UpdateGapResult =
  | {
      status: 200;
      body: { id: string; state: "open" | "resolved"; resolvedAt: string | null; resolutionArticleId: string | null };
    }
  | { status: 404 | 409 | 422; code: string; message: string };

export function updateGapState(
  db: SqliteDatabase,
  params: {
    siteId: string;
    ownerId: string;
    gapId: string;
    expectedState: "open" | "resolved";
    nextState: "open" | "resolved";
    resolutionArticleId?: string | null;
  }
): UpdateGapResult {
  const now = Date.now();

  return db.transaction((): UpdateGapResult => {
    const gap = db
      .prepare("SELECT id, state FROM gaps WHERE site_id = ? AND id = ?")
      .get(params.siteId, params.gapId) as { id: string; state: "open" | "resolved" } | undefined;

    if (!gap) {
      return { status: 404, code: "not_found", message: "Gap not found." };
    }
    if (gap.state !== params.expectedState) {
      return { status: 409, code: "state_conflict", message: "Gap state changed in another session." };
    }

    if (params.resolutionArticleId) {
      const art = db
        .prepare("SELECT id FROM articles WHERE site_id = ? AND id = ?")
        .get(params.siteId, params.resolutionArticleId) as { id: string } | undefined;
      if (!art) {
        return { status: 422, code: "invalid_article", message: "Resolution article not found." };
      }
    }

    const resolvedAt = params.nextState === "resolved" ? now : null;
    const resolvedBy = params.nextState === "resolved" ? params.ownerId : null;
    const resolutionArticleId =
      params.nextState === "resolved" ? (params.resolutionArticleId ?? null) : null;

    db.prepare(
      `UPDATE gaps
       SET state = ?, resolved_at = ?, resolved_by = ?, resolution_article_id = ?
       WHERE id = ?`
    ).run(params.nextState, resolvedAt, resolvedBy, resolutionArticleId, gap.id);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'gap.changed', ?, ?)`
    ).run(params.siteId, JSON.stringify({ gapId: gap.id, state: params.nextState }), now);

    return {
      status: 200,
      body: {
        id: gap.id,
        state: params.nextState,
        resolvedAt: resolvedAt ? new Date(resolvedAt).toISOString() : null,
        resolutionArticleId,
      },
    };
  })();
}
