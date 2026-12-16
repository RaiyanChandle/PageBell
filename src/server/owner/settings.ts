import { normalizeOrigin } from "@/core/origins";
import type { SqliteDatabase } from "@/server/db/connection";
import { generateId } from "@/server/security/crypto";

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getOwnerSettings(db: SqliteDatabase, siteId: string, appOrigin: string) {
  const site = db
    .prepare(
      `SELECT public_key, display_name, greeting, color, position, timezone, settings_version
       FROM sites WHERE id = ?`
    )
    .get(siteId) as {
    public_key: string;
    display_name: string;
    greeting: string;
    color: string;
    position: "left" | "right";
    timezone: string;
    settings_version: number;
  };

  const origins = db
    .prepare(
      `SELECT id, origin, added_at FROM allowed_origins
       WHERE site_id = ? AND revoked_at IS NULL
       ORDER BY added_at ASC, id ASC`
    )
    .all(siteId) as Array<{ id: string; origin: string; added_at: number }>;

  return {
    publicKey: site.public_key,
    displayName: site.display_name,
    greeting: site.greeting,
    color: site.color,
    position: site.position,
    timezone: site.timezone,
    settingsVersion: site.settings_version,
    origins: origins.map((o) => ({
      id: o.id,
      origin: o.origin,
      addedAt: new Date(o.added_at).toISOString(),
    })),
    scriptTag: `<script defer src="${appOrigin}/widget.js" data-site="${site.public_key}"></script>`,
  };
}

export type UpdateSettingsInput = {
  expectedVersion: number;
  displayName: string;
  greeting: string;
  color: string;
  position: "left" | "right";
  timezone: string;
  origins: string[];
  confirmDisable?: boolean;
};

type UpdateSettingsResult =
  | { ok: true; settings: ReturnType<typeof getOwnerSettings> }
  | { ok: false; status: 409 | 422; code: string; message: string };

export function updateOwnerSettings(
  db: SqliteDatabase,
  siteId: string,
  appOrigin: string,
  input: UpdateSettingsInput
): UpdateSettingsResult {
  const displayName = input.displayName.trim();
  const greeting = input.greeting.trim();
  const color = input.color.trim().toLowerCase();
  const timezone = input.timezone.trim();

  if ([...displayName].length < 1 || [...displayName].length > 60) {
    return { ok: false, status: 422, code: "invalid_display_name", message: "Display name must be 1 to 60 characters." };
  }
  if ([...greeting].length < 1 || [...greeting].length > 240) {
    return { ok: false, status: 422, code: "invalid_greeting", message: "Greeting must be 1 to 240 characters." };
  }
  if (!/^#[0-9a-f]{6}$/.test(color)) {
    return { ok: false, status: 422, code: "invalid_color", message: "Brand color must be a 6-digit hex value (e.g. #1f4e5f)." };
  }
  if (!isValidTimeZone(timezone)) {
    return { ok: false, status: 422, code: "invalid_timezone", message: "Time zone must be a valid IANA identifier." };
  }

  const normalizedOrigins: string[] = [];
  const seenOrigins = new Set<string>();
  const allowLocalHttp = appOrigin.startsWith("http://");

  for (const raw of input.origins) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeOrigin(trimmed, { allowLocalHttp: allowLocalHttp || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(trimmed) });
    if (!norm) {
      return {
        ok: false,
        status: 422,
        code: "invalid_origin",
        message: `Invalid allowed origin "${trimmed}". Use exact scheme, host, and port without a path.`,
      };
    }
    if (seenOrigins.has(norm)) {
      return {
        ok: false,
        status: 422,
        code: "duplicate_origin",
        message: `Duplicate origin: ${norm}`,
      };
    }
    seenOrigins.add(norm);
    normalizedOrigins.push(norm);
  }

  const now = Date.now();

  return db.transaction((): UpdateSettingsResult => {
    const current = db
      .prepare("SELECT settings_version FROM sites WHERE id = ?")
      .get(siteId) as { settings_version: number };

    if (current.settings_version !== input.expectedVersion) {
      return {
        ok: false,
        status: 409,
        code: "version_conflict",
        message: "Settings were modified in another session. Reload and review before saving.",
      };
    }

    const activeRows = db
      .prepare("SELECT id, origin FROM allowed_origins WHERE site_id = ? AND revoked_at IS NULL")
      .all(siteId) as Array<{ id: string; origin: string }>;

    if (activeRows.length > 0 && normalizedOrigins.length === 0 && !input.confirmDisable) {
      return {
        ok: false,
        status: 422,
        code: "confirm_disable_required",
        message: "Confirm disabling the widget before removing the final allowed origin.",
      };
    }

    const activeByOrigin = new Map(activeRows.map((r) => [r.origin, r.id]));

    // Revoke removed origins and terminate their visitor sessions immediately
    for (const row of activeRows) {
      if (!seenOrigins.has(row.origin)) {
        db.prepare("UPDATE allowed_origins SET revoked_at = ? WHERE id = ?").run(now, row.id);
        db.prepare(
          "UPDATE visitor_sessions SET revoked_at = ? WHERE site_id = ? AND origin_id = ? AND revoked_at IS NULL"
        ).run(now, siteId, row.id);
      }
    }

    // Add newly authorized origins (creates a fresh row id)
    for (const origin of normalizedOrigins) {
      if (!activeByOrigin.has(origin)) {
        db.prepare(
          "INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES (?, ?, ?, ?)"
        ).run(generateId("orig"), siteId, origin, now);
      }
    }

    db.prepare(
      `UPDATE sites
       SET display_name = ?, greeting = ?, color = ?, position = ?, timezone = ?, settings_version = settings_version + 1, updated_at = ?
       WHERE id = ?`
    ).run(displayName, greeting, color, input.position, timezone, now, siteId);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'settings.changed', ?, ?)`
    ).run(siteId, JSON.stringify({ settingsVersion: current.settings_version + 1 }), now);

    return { ok: true, settings: getOwnerSettings(db, siteId, appOrigin) };
  })();
}
