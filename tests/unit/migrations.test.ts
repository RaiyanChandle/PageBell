import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/server/db/connection";
import { runMigrations, verifyDatabaseIntegrity } from "@/server/db/migrations";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-mig-"));
  tempDirs.push(dir);
  return path.join(dir, "test.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("SQLite migrations (T12)", () => {
  it("applies initial migration idempotently, preserves data, and passes integrity checks", () => {
    const dbPath = createTempDbPath();
    const db = openDatabase(dbPath);

    try {
      const first = runMigrations(db);
      expect(first.applied).toEqual(["0001_initial"]);
      expect(first.alreadyApplied).toEqual([]);
      expect(first.currentVersion).toBe("0001_initial");

      const now = Date.now();
      db.prepare(
        `INSERT INTO sites (id, public_key, display_name, greeting, color, position, timezone, settings_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("site_1", "alder", "Alder Bicycle Works", "Hi!", "#1f4e5f", "right", "America/Los_Angeles", 1, now, now);

      const second = runMigrations(db);
      expect(second.applied).toEqual([]);
      expect(second.alreadyApplied).toEqual(["0001_initial"]);

      const site = db.prepare("SELECT public_key FROM sites WHERE id = ?").get("site_1") as { public_key: string };
      expect(site.public_key).toBe("alder");

      const checks = verifyDatabaseIntegrity(db);
      expect(checks.integrityOk).toBe(true);
      expect(checks.foreignKeyViolations).toEqual([]);
    } finally {
      db.close();
    }
  });

  it("rejects invalid foreign keys, cross-site references, and bad vector sizes", () => {
    const db = openDatabase(createTempDbPath());
    try {
      runMigrations(db);
      const now = Date.now();

      db.prepare(
        `INSERT INTO sites (id, public_key, display_name, greeting, color, position, timezone, settings_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("site_a", "alder", "Alder", "Hi", "#111111", "right", "America/Los_Angeles", 1, now, now);

      db.prepare(
        `INSERT INTO sites (id, public_key, display_name, greeting, color, position, timezone, settings_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("site_b", "other", "Other", "Hi", "#222222", "left", "UTC", 1, now, now);

      // Foreign key failure: allowed_origins referencing nonexistent site
      expect(() =>
        db.prepare(
          "INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES (?, ?, ?, ?)"
        ).run("orig_missing", "nonexistent_site", "http://127.0.0.1:8080", now)
      ).toThrow();

      // Cross-site composite FK failure: article in site_a, revision claiming site_b
      db.prepare(
        "INSERT INTO articles (id, site_id, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      ).run("art_1", "site_a", "text", now, now);

      expect(() =>
        db.prepare(
          `INSERT INTO revisions (id, site_id, article_id, number, title, body, content_hash, state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run("rev_1", "site_b", "art_1", 1, "Title", "Body", "hash", "indexing", now)
      ).toThrow();

      // Trigger check: active_revision_id must belong to same article
      db.prepare(
        "INSERT INTO articles (id, site_id, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      ).run("art_2", "site_a", "text", now, now);
      db.prepare(
        `INSERT INTO revisions (id, site_id, article_id, number, title, body, content_hash, state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("rev_2", "site_a", "art_2", 1, "Title 2", "Body 2", "hash2", "published", now);

      expect(() =>
        db.prepare("UPDATE articles SET active_revision_id = ? WHERE id = ?").run("rev_2", "art_1")
      ).toThrow(/active_revision_id/);

      // Vector length check: must be exactly 1536 bytes (384 float32)
      expect(() =>
        db.prepare(
          `INSERT INTO chunks (id, site_id, revision_id, ordinal, page_number, text, units_json, token_count, model_fingerprint, vector)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run("chk_bad", "site_a", "rev_2", 0, null, "text", "[]", 5, "fp1", Buffer.alloc(16))
      ).toThrow();
    } finally {
      db.close();
    }
  });

  it("indexes only completed searchable messages in FTS5 and supports safe literal search", () => {
    const db = openDatabase(createTempDbPath());
    try {
      runMigrations(db);
      const now = Date.now();

      db.prepare(
        `INSERT INTO sites (id, public_key, display_name, greeting, color, position, timezone, settings_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("site_1", "alder", "Alder", "Hi", "#111111", "right", "UTC", 1, now, now);
      db.prepare(
        "INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES (?, ?, ?, ?)"
      ).run("orig_1", "site_1", "http://127.0.0.1:8080", now);
      db.prepare(
        "INSERT INTO visitor_sessions (id, site_id, origin_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run("vs_1", "site_1", "orig_1", "th_1", now, now + 10000);
      db.prepare(
        "INSERT INTO conversations (id, site_id, visitor_session_id, state, last_message_at, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).run("conv_1", "site_1", "vs_1", "bot", now, now);

      // Partial message should NOT be indexed
      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("msg_partial", "site_1", "conv_1", 1, "assistant", "answer", "partial", "puncture draft", now);

      // Complete message SHOULD be indexed
      db.prepare(
        `INSERT INTO messages (id, site_id, conversation_id, seq, role, kind, status, body, created_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run("msg_done", "site_1", "conv_1", 2, "visitor", "text", "complete", "How much for a puncture?", now, now);

      const hits = db
        .prepare(
          `SELECT m.id FROM messages_fts f
           JOIN messages m ON m.rowid = f.rowid
           WHERE messages_fts MATCH ? AND m.site_id = ?`
        )
        .all('"puncture"', "site_1") as Array<{ id: string }>;

      expect(hits).toEqual([{ id: "msg_done" }]);
    } finally {
      db.close();
    }
  });

  it("refuses modified migration files or unknown newer database versions", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-mig-dir-"));
    tempDirs.push(dir);
    const migFile = path.join(dir, "0001_test.sql");
    fs.writeFileSync(migFile, "CREATE TABLE t1 (id TEXT PRIMARY KEY);", "utf8");

    const db = openDatabase(createTempDbPath());
    try {
      runMigrations(db, dir);

      // Modify applied migration
      fs.writeFileSync(migFile, "CREATE TABLE t1 (id TEXT PRIMARY KEY, extra TEXT);", "utf8");
      expect(() => runMigrations(db, dir)).toThrow(/Checksum mismatch/);

      // Unknown newer migration in DB
      fs.unlinkSync(migFile);
      fs.writeFileSync(path.join(dir, "0002_other.sql"), "CREATE TABLE t2 (id TEXT PRIMARY KEY);", "utf8");
      expect(() => runMigrations(db, dir)).toThrow(/unsupported or unknown migration version/);
    } finally {
      db.close();
    }
  });
});
