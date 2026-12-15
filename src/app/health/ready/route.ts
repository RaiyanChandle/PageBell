import { NextResponse } from "next/server";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";

export const dynamic = "force-dynamic";

export function GET() {
  let db: ReturnType<typeof openDatabase> | null = null;
  try {
    const config = getAppConfig();
    db = openDatabase(config.DB_PATH);
    const mig = db
      .prepare("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1")
      .get() as { version: string } | undefined;

    if (!mig) {
      return NextResponse.json(
        { status: "not_ready", reason: "schema_not_migrated" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const worker = db
      .prepare("SELECT worker_id, last_seen_at, model_fingerprint, state FROM worker_status WHERE id = 1")
      .get() as
      | { worker_id: string; last_seen_at: number; model_fingerprint: string; state: string }
      | undefined;

    const now = Date.now();
    const workerFresh = Boolean(worker && now - worker.last_seen_at <= 20_000);

    return NextResponse.json(
      {
        status: workerFresh ? "ready" : "degraded",
        migrationVersion: mig.version,
        workerFresh,
        workerState: worker?.state ?? "missing",
      },
      {
        status: workerFresh ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        status: "not_ready",
        reason: err instanceof Error ? err.message : "unknown_error",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  } finally {
    db?.close();
  }
}
