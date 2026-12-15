import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export type SqliteDatabase = Database.Database;

export function openDatabase(dbPath: string): SqliteDatabase {
  const isMemory = dbPath === ":memory:" || dbPath.startsWith("file::memory:");
  if (!isMemory) {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  if (!isMemory) {
    db.pragma("journal_mode = WAL");
  }
  return db;
}
