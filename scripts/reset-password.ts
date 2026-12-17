import "dotenv/config";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { hashPassword } from "@/server/security/crypto";

async function main() {
  const emailArg = process.argv[2];
  if (!emailArg) {
    console.error("Usage: npx tsx scripts/reset-password.ts <owner-email>");
    process.exit(1);
  }

  const rl = readline.createInterface({ input, output });
  let newPassword: string;
  try {
    newPassword = await rl.question("Enter new owner password (14-128 chars): ");
  } finally {
    rl.close();
  }

  if (newPassword.length < 14 || newPassword.length > 128) {
    throw new Error("Password must be 14 to 128 characters.");
  }

  const config = getAppConfig();
  const db = openDatabase(config.DB_PATH);
  try {
    const normEmail = emailArg.trim().toLowerCase();
    const owner = db
      .prepare("SELECT id, site_id FROM owners WHERE email_normalized = ?")
      .get(normEmail) as { id: string; site_id: string } | undefined;

    if (!owner) {
      throw new Error("Owner account not found.");
    }

    const hash = await hashPassword(newPassword);
    const now = Date.now();

    db.transaction(() => {
      db.prepare("UPDATE owners SET password_hash = ?, updated_at = ? WHERE id = ?").run(
        hash,
        now,
        owner.id
      );
      db.prepare(
        "UPDATE owner_sessions SET revoked_at = ? WHERE owner_id = ? AND revoked_at IS NULL"
      ).run(now, owner.id);
    })();

    console.log(
      JSON.stringify({
        event: "owner.password_reset",
        ownerId: owner.id,
        sessionsRevoked: true,
      })
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : "Password reset failed");
  process.exit(1);
});
