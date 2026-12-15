import "dotenv/config";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";

async function main(): Promise<void> {
  const config = getAppConfig();
  const db = openDatabase(config.DB_PATH);
  try {
    const result = await bootstrapInstallation(db, config);
    console.log(
      JSON.stringify({
        event: "bootstrap.complete",
        siteId: result.siteId,
        publicKey: result.publicKey,
        ownerCreated: result.ownerCreated,
        sampleOriginAdded: result.sampleOriginAdded,
        a1Seeded: result.seededArticles > 0,
        seededArticles: result.seededArticles,
      })
    );
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      event: "bootstrap.failed",
      message: err instanceof Error ? err.message : "Unknown bootstrap error",
    })
  );
  process.exit(1);
});
