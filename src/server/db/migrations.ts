import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SqliteDatabase } from "./connection";

export interface MigrationResult {
  applied: string[];
  alreadyApplied: string[];
  currentVersion: string | null;
}

interface AppliedMigrationRow {
  version: string;
  checksum: string;
  applied_at: number;
}

function sha256(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function loadMigrationFiles(migrationsDir: string): Array<{
  version: string;
  filename: string;
  sql: string;
  checksum: string;
}> {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return entries.map((filename) => {
    const version = filename.replace(/\.sql$/, "");
    const sql = fs.readFileSync(path.join(migrationsDir, filename), "utf8");
    return {
      version,
      filename,
      sql,
      checksum: sha256(sql),
    };
  });
}

export function runMigrations(
  db: SqliteDatabase,
  migrationsDir = path.resolve(process.cwd(), "db", "migrations")
): MigrationResult {
  const files = loadMigrationFiles(migrationsDir);
  if (files.length === 0) {
    throw new Error(`No migration files found in ${migrationsDir}`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const appliedRows = db
    .prepare("SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version ASC")
    .all() as AppliedMigrationRow[];

  const fileMap = new Map(files.map((f) => [f.version, f]));
  const appliedMap = new Map(appliedRows.map((r) => [r.version, r]));

  for (const row of appliedRows) {
    const file = fileMap.get(row.version);
    if (!file) {
      throw new Error(
        `Database contains unsupported or unknown migration version: ${row.version}`
      );
    }
    if (file.checksum !== row.checksum) {
      throw new Error(
        `Checksum mismatch for applied migration ${row.version}: file was modified after application`
      );
    }
  }

  const applied: string[] = [];
  const alreadyApplied: string[] = [];

  for (const file of files) {
    if (appliedMap.has(file.version)) {
      alreadyApplied.push(file.version);
      continue;
    }

    const applyOne = db.transaction(() => {
      db.exec(file.sql);
      db.prepare(
        "INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)"
      ).run(file.version, file.checksum, Date.now());
    });

    applyOne();
    applied.push(file.version);
  }

  const latest = files[files.length - 1]?.version ?? null;
  return {
    applied,
    alreadyApplied,
    currentVersion: latest,
  };
}

export function verifyDatabaseIntegrity(db: SqliteDatabase): {
  integrityOk: boolean;
  foreignKeyViolations: unknown[];
} {
  const integrityRow = db.pragma("integrity_check", { simple: true });
  const fkViolations = db.pragma("foreign_key_check") as unknown[];
  return {
    integrityOk: integrityRow === "ok",
    foreignKeyViolations: fkViolations,
  };
}
