import { openDatabase } from "@/server/db/connection";
import {
  authorizeOwnerRequest,
  IDLE_TIMEOUT_MS,
  ownerJsonError,
} from "@/server/owner/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request, { isPassiveFeed: true });
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const url = new URL(request.url);
  const afterParam = url.searchParams.get("after") ?? "0";
  if (!/^\d+$/.test(afterParam)) {
    ctx.db.close();
    return ownerJsonError(422, "validation_error", "Invalid cursor");
  }

  let cursor = Number(afterParam);
  const meta = ctx.db.prepare("SELECT pruned_through FROM event_meta WHERE id = 1").get() as
    | { pruned_through: number }
    | undefined;
  if (meta && cursor < meta.pruned_through) {
    ctx.db.close();
    return ownerJsonError(410, "cursor_pruned", "Event cursor is older than retained history");
  }

  const dbPath = ctx.config.DB_PATH;
  const siteId = ctx.siteId;
  const sessionId = ctx.sessionId;
  ctx.db.close();

  const streamDb = openDatabase(dbPath);
  const encoder = new TextEncoder();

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
          const sess = streamDb
            .prepare(
              `SELECT last_active_at, expires_at, revoked_at
               FROM owner_sessions WHERE id = ? AND site_id = ?`
            )
            .get(sessionId, siteId) as
            | { last_active_at: number; expires_at: number; revoked_at: number | null }
            | undefined;

          if (
            !sess ||
            sess.revoked_at !== null ||
            sess.expires_at <= now ||
            now - sess.last_active_at > IDLE_TIMEOUT_MS
          ) {
            controller.enqueue(encoder.encode("event: access.revoked\ndata: {}\n\n"));
            cleanup();
            return;
          }

          const rows = streamDb
            .prepare(
              `SELECT id, type, payload_json
               FROM events
               WHERE site_id = ? AND audience IN ('owner', 'both') AND id > ?
               ORDER BY id ASC
               LIMIT 50`
            )
            .all(siteId, cursor) as Array<{ id: number; type: string; payload_json: string }>;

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
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      "Content-Encoding": "identity",
    },
  });
}
