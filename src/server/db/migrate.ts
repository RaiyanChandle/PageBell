import path from "node:path";
import { openDatabase } from "./connection";
import { runMigrations, verifyDatabaseIntegrity } from "./migrations";

function main(): void {
  const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), "data", "pagebell.sqlite");
  const db = openDatabase(dbPath);
  try {
    const result = runMigrations(db);
    const checks = verifyDatabaseIntegrity(db);
    if (!checks.integrityOk || checks.foreignKeyViolations.length > 0) {
      throw new Error(
        `Database integrity check failed: integrity=${checks.integrityOk}, fkViolations=${checks.foreignKeyViolations.length}`
      );
    }
    console.log(
      JSON.stringify({
        event: "db.migrate.complete",
        dbPath,
        currentVersion: result.currentVersion,
        applied: result.applied,
        alreadyApplied: result.alreadyApplied,
        integrityOk: checks.integrityOk,
      })
    );
  } finally {
    db.close();
  }
}

main();
