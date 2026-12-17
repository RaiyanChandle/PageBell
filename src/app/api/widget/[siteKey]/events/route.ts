import { z } from "zod";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import {
  authorizeVisitorSession,
  authorizeWidgetOrigin,
  handleWidgetPreflight,
  jsonError,
  widgetCorsHeaders,
} from "@/server/widget/auth";
import { reconcileStrandedTurn } from "@/server/widget/recovery";

export const dynamic = "force-dynamic";

const EventsRequestSchema = z
  .object({
    conversationId: z.string().min(1).max(128),
    after: z.string().regex(/^\d+$/).optional().default("0"),
  })
  .strict();

export function OPTIONS(
  request: Request,
  context: { params: Promise<{ siteKey: string }> }
) {
  return context.params.then(({ siteKey }) => handleWidgetPreflight(request, siteKey));
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteKey: string }> }
) {
  const { siteKey } = await context.params;
  const auth = authorizeWidgetOrigin(request, siteKey);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  let keepDbForStream = false;

  try {
    const sess = authorizeVisitorSession(ctx, request);
    if (!sess.ok) return sess.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "invalid_json", "Invalid JSON body", ctx.originHeader);
    }

    const parsed = EventsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(422, "validation_error", "Invalid events request", ctx.originHeader);
    }

    const { conversationId, after } = parsed.data;
    const conv = ctx.db
      .prepare("SELECT id FROM conversations WHERE site_id = ? AND id = ? AND visitor_session_id = ?")
      .get(ctx.site.id, conversationId, sess.sessionId) as { id: string } | undefined;

    if (!conv) {
      return jsonError(404, "not_found", "Conversation not found", ctx.originHeader);
    }

    let cursor = Number(after);
    const meta = ctx.db.prepare("SELECT pruned_through FROM event_meta WHERE id = 1").get() as
      | { pruned_through: number }
      | undefined;
    if (meta && cursor < meta.pruned_through) {
      return jsonError(410, "cursor_pruned", "Event cursor is older than retained history", ctx.originHeader);
    }

    // Close the initial auth DB handle and open a dedicated read handle for the stream
    const config = getAppConfig();
    ctx.db.close();
    keepDbForStream = true;

    const streamDb = openDatabase(config.DB_PATH);
    const encoder = new TextEncoder();
    const siteId = ctx.site.id;
    const sessionId = sess.sessionId;
    const originId = ctx.originRecord.id;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let lastHeartbeat = Date.now();
        let timer: ReturnType<typeof setInterval> | null = null;

        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (timer) clearInterval(timer);
          try {
            streamDb.close();
          } catch {
            // ignore
          }
          try {
            controller.close();
          } catch {
            // ignore
          }
        };

        request.signal.addEventListener("abort", cleanup, { once: true });

        const tick = () => {
          if (closed) return;
          try {
            const now = Date.now();
            // Revalidate origin & session on every polling cycle
            const validSession = streamDb
              .prepare(
                `SELECT vs.id
                 FROM visitor_sessions vs
                 JOIN allowed_origins ao ON ao.site_id = vs.site_id AND ao.id = vs.origin_id
                 WHERE vs.site_id = ? AND vs.id = ? AND vs.origin_id = ?
                   AND vs.revoked_at IS NULL AND vs.expires_at > ?
                   AND ao.revoked_at IS NULL`
              )
              .get(siteId, sessionId, originId, now) as { id: string } | undefined;

            if (!validSession) {
              controller.enqueue(
                encoder.encode(`event: access.revoked\ndata: ${JSON.stringify({ conversationId })}\n\n`)
              );
              cleanup();
              return;
            }

            reconcileStrandedTurn(streamDb, siteId, conversationId, now);

            const rows = streamDb
              .prepare(
                `SELECT id, type, payload_json
                 FROM events
                 WHERE site_id = ? AND conversation_id = ? AND audience IN ('thread', 'both') AND id > ?
                 ORDER BY id ASC
                 LIMIT 50`
              )
              .all(siteId, conversationId, cursor) as Array<{
              id: number;
              type: string;
              payload_json: string;
            }>;

            for (const row of rows) {
              cursor = row.id;
              controller.enqueue(
                encoder.encode(`id: ${row.id}\nevent: ${row.type}\ndata: ${row.payload_json}\n\n`)
              );
            }

            if (now - lastHeartbeat >= 15_000) {
              lastHeartbeat = now;
              controller.enqueue(encoder.encode(": heartbeat\n\n"));
            }
          } catch {
            cleanup();
          }
        };

        tick();
        timer = setInterval(tick, 200);
      },
      cancel() {
        try {
          streamDb.close();
        } catch {
          // ignore
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        ...widgetCorsHeaders(ctx.originHeader),
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        "Content-Encoding": "identity",
      },
    });
  } finally {
    if (!keepDbForStream) {
      ctx.db.close();
    }
  }
}
