import { NextResponse } from "next/server";
import { authorizeOwnerRequest } from "@/server/owner/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = authorizeOwnerRequest(request);
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  try {
    const mig = ctx.db
      .prepare("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1")
      .get() as { version: string } | undefined;

    const worker = ctx.db
      .prepare("SELECT worker_id, last_seen_at, model_fingerprint, state, safe_error_code FROM worker_status WHERE id = 1")
      .get() as
      | {
          worker_id: string;
          last_seen_at: number;
          model_fingerprint: string;
          state: string;
          safe_error_code: string | null;
        }
      | undefined;

    const lastCall = ctx.db
      .prepare(
        `SELECT outcome, started_at, ended_at FROM model_calls
         WHERE site_id = ? ORDER BY started_at DESC LIMIT 1`
      )
      .get(ctx.siteId) as
      | { outcome: string; started_at: number; ended_at: number | null }
      | undefined;

    const indexCounts = ctx.db
      .prepare(
        `SELECT
           SUM(CASE WHEN state = 'published' THEN 1 ELSE 0 END) as published_count,
           SUM(CASE WHEN state = 'indexing' THEN 1 ELSE 0 END) as indexing_count,
           SUM(CASE WHEN state = 'failed' THEN 1 ELSE 0 END) as failed_count
         FROM revisions WHERE site_id = ?`
      )
      .get(ctx.siteId) as {
      published_count: number | null;
      indexing_count: number | null;
      failed_count: number | null;
    };

    const now = Date.now();
    const workerFresh = Boolean(worker && now - worker.last_seen_at <= 20_000);

    return NextResponse.json(
      {
        ready: Boolean(mig && workerFresh),
        migrationVersion: mig?.version ?? null,
        worker: {
          fresh: workerFresh,
          state: worker?.state ?? "missing",
          lastSeenAt: worker ? new Date(worker.last_seen_at).toISOString() : null,
          modelFingerprint: worker?.model_fingerprint ?? null,
          safeErrorCode: worker?.safe_error_code ?? null,
        },
        index: {
          published: indexCounts.published_count ?? 0,
          indexing: indexCounts.indexing_count ?? 0,
          failed: indexCounts.failed_count ?? 0,
        },
        provider: {
          lastOutcome: lastCall?.outcome ?? null,
          lastCheckAt: lastCall ? new Date(lastCall.started_at).toISOString() : null,
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    ctx.db.close();
  }
}
