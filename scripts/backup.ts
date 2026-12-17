import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";

async function main() {
  const destArg = process.argv[2];
  if (!destArg) {
    console.error("Usage: npx tsx scripts/backup.ts <destination-file.sqlite>");
    process.exit(1);
  }
  const destPath = path.resolve(destArg);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  const config = getAppConfig();
  const db = openDatabase(config.DB_PATH);
  try {
    await db.backup(destPath);
    console.log(JSON.stringify({ event: "db.backup.complete", destPath }));
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
