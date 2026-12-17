import type { SqliteDatabase } from "@/server/db/connection";
import { hmacSha256Hex } from "@/server/security/crypto";

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export function checkRateLimit(
  db: SqliteDatabase,
  params: {
    siteId: string;
    bucket: string;
    rawKey: string;
    appSecret: string;
    limit: number;
    windowMs: number;
    actionId: string;
    nowMs?: number;
    recordHit?: boolean;
  }
): RateLimitCheckResult {
  const now = params.nowMs ?? Date.now();
  const cutoff = now - params.windowMs;
  const keyHmac = hmacSha256Hex(params.appSecret, `${params.bucket}:${params.rawKey}`);

  return db.transaction((): RateLimitCheckResult => {
    db.prepare(
      "DELETE FROM rate_hits WHERE site_id = ? AND bucket = ? AND occurred_at <= ?"
    ).run(params.siteId, params.bucket, cutoff);

    const row = db
      .prepare(
        `SELECT COUNT(*) as c, MIN(occurred_at) as oldest
         FROM rate_hits
         WHERE site_id = ? AND bucket = ? AND key_hmac = ? AND occurred_at > ?`
      )
      .get(params.siteId, params.bucket, keyHmac, cutoff) as {
      c: number;
      oldest: number | null;
    };

    if (row.c >= params.limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(((row.oldest ?? now) + params.windowMs - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds };
    }

    if (params.recordHit !== false) {
      db.prepare(
        `INSERT INTO rate_hits (site_id, bucket, key_hmac, occurred_at, action_id)
         VALUES (?, ?, ?, ?, ?)`
      ).run(params.siteId, params.bucket, keyHmac, now, params.actionId);
    }

    return { allowed: true, retryAfterSeconds: 0 };
  })();
}
