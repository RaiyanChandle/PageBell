import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { verifyDatabaseIntegrity } from "@/server/db/migrations";

async function main() {
  const srcArg = process.argv[2];
  if (!srcArg) {
    console.error("Usage: npx tsx scripts/restore.ts <backup-file.sqlite>");
    process.exit(1);
  }
  const srcPath = path.resolve(srcArg);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Backup file not found: ${srcPath}`);
  }

  const backupDb = openDatabase(srcPath);
  try {
    const check = verifyDatabaseIntegrity(backupDb);
    if (!check.integrityOk || check.foreignKeyViolations.length > 0) {
      throw new Error("Backup file failed integrity or foreign-key check");
    }

    const config = getAppConfig();
    const targetPath = path.resolve(config.DB_PATH);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });

    await backupDb.backup(targetPath);
    console.log(JSON.stringify({ event: "db.restore.complete", targetPath }));
  } finally {
    backupDb.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
