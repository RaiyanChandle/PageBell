import fs from "node:fs";
import path from "node:path";
import type { SqliteDatabase } from "@/server/db/connection";
import { runMigrations, verifyDatabaseIntegrity } from "@/server/db/migrations";
import type { AppConfig } from "@/server/config/env";
import { getBootstrapConfig } from "@/server/config/env";
import { generateId, hashPassword } from "@/server/security/crypto";
import {
  createArticleAndQueueIndex,
  replaceArticleAndQueueIndex,
  type ArticleKind,
} from "@/server/knowledge/service";
import { getLocalEmbedder, MODEL_FINGERPRINT, type LocalEmbedder } from "@/worker/embeddings";
import { processIndexJob } from "@/worker/index-job";

export const SAMPLE_A1_TITLE = "Service prices";
export const SAMPLE_A1_BODY = [
  "A flat repair costs $18 per wheel, including a standard inner tube and labor.",
  "A brake adjustment costs $24 per bicycle, including both front and rear brakes. Replacement pads cost extra.",
  "A commuter tune-up costs $75. The commuter tune-up includes brake adjustment, gear adjustment and chain lubrication. Replacement parts cost extra.",
].join("\n\n");

export const SAMPLE_A2_TITLE = "Visit the workshop";
export const SAMPLE_A2_BODY = [
  "Alder Bicycle Works is at 18 Alder Lane, Cedar Bay, Oregon. The workshop is open Tuesday through Saturday from 9 am to 6 pm Pacific time. The workshop is closed on Sundays and Mondays.",
  "Email hello@alderbikes.example to request an appointment. Include your preferred day and a short description of the problem.",
].join("\n\n");

export const SAMPLE_A3_TITLE = "Walk-in repairs";
export const SAMPLE_A3_QUESTION = "Can I bring in a bike without an appointment?";
export const SAMPLE_A3_ANSWER =
  "Walk-ins are welcome during opening hours. We can check the bike on arrival, but we cannot guarantee a same-day repair.";

export const SAMPLE_A4_TITLE = "What to bring";
export const SAMPLE_A4_QUESTION = "What should I bring for a repair?";
export const SAMPLE_A4_ANSWER =
  "Bring your bicycle and the key for any locking wheel nuts. Remove bags and loose accessories before leaving the bike with us.";

export const SAMPLE_A5_TITLE = "Repair policies";

export interface BootstrapResult {
  siteId: string;
  publicKey: string;
  ownerCreated: boolean;
  sampleOriginAdded: boolean;
  seededArticles: number;
}

export async function bootstrapInstallation(
  db: SqliteDatabase,
  config: AppConfig,
  env: Record<string, string | undefined> = process.env,
  options?: { embedder?: LocalEmbedder }
): Promise<BootstrapResult> {
  runMigrations(db);
  const integrity = verifyDatabaseIntegrity(db);
  if (!integrity.integrityOk || integrity.foreignKeyViolations.length > 0) {
    throw new Error("Database integrity check failed during bootstrap");
  }

  const bootstrapCreds = getBootstrapConfig(env);
  const now = Date.now();
  const normalizedEmail = bootstrapCreds.OWNER_EMAIL.trim().toLowerCase();

  const existingSite = db
    .prepare("SELECT id, public_key FROM sites LIMIT 1")
    .get() as { id: string; public_key: string } | undefined;

  let siteId: string;
  let publicKey: string;

  if (!existingSite) {
    siteId = generateId("site");
    publicKey = config.SEED_SAMPLE ? "alder" : generateId("pk");
    const displayName = config.SEED_SAMPLE ? "Alder Bicycle Works" : "Support";
    const greeting = config.SEED_SAMPLE
      ? "Hi! What would you like to know about repairs, prices or visiting the shop?"
      : "Hi! How can we help you today?";

    db.prepare(
      `INSERT INTO sites (id, public_key, display_name, greeting, color, position, timezone, settings_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      siteId,
      publicKey,
      displayName,
      greeting,
      "#1f4e5f",
      "right",
      config.SITE_TIMEZONE,
      1,
      now,
      now
    );
  } else {
    siteId = existingSite.id;
    publicKey = existingSite.public_key;
  }

  let ownerCreated = false;
  const existingOwner = db
    .prepare("SELECT id FROM owners WHERE site_id = ?")
    .get(siteId) as { id: string } | undefined;

  if (!existingOwner) {
    const passwordHash = await hashPassword(bootstrapCreds.OWNER_PASSWORD);
    db.prepare(
      `INSERT INTO owners (id, site_id, email_normalized, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(generateId("own"), siteId, normalizedEmail, passwordHash, now, now);
    ownerCreated = true;
  }

  let sampleOriginAdded = false;
  let seededArticles = 0;

  if (config.SEED_SAMPLE) {
    const existingSeedRun = db
      .prepare("SELECT completed_at FROM seed_runs WHERE site_id = ? AND seed_version = ?")
      .get(siteId, "day2-a1-a5-v1") as { completed_at: number } | undefined;

    if (!existingSeedRun) {
      const existingOrigin = db
        .prepare(
          "SELECT id FROM allowed_origins WHERE site_id = ? AND origin = ? AND revoked_at IS NULL"
        )
        .get(siteId, config.SAMPLE_ORIGIN) as { id: string } | undefined;

      if (!existingOrigin) {
        db.prepare(
          "INSERT INTO allowed_origins (id, site_id, origin, added_at) VALUES (?, ?, ?, ?)"
        ).run(generateId("orig"), siteId, config.SAMPLE_ORIGIN, now);
        sampleOriginAdded = true;
      }

      const embedder = options?.embedder ?? (await getLocalEmbedder(config.MODEL_DIR));
      const pdfPath = path.resolve(process.cwd(), "sample", "shop", "repair-policies.pdf");
      if (!fs.existsSync(pdfPath)) {
        throw new Error(`Sample PDF not found at ${pdfPath}. Run sample/shop/generate-pdf.mjs first.`);
      }
      const pdfBytes = fs.readFileSync(pdfPath);

      const sampleSpecs: Array<{
        seedKey: string;
        kind: ArticleKind;
        title: string;
        question?: string;
        body?: string;
        pdfBytes?: Buffer;
      }> = [
        { seedKey: "alder-a1", kind: "text", title: SAMPLE_A1_TITLE, body: SAMPLE_A1_BODY },
        { seedKey: "alder-a2", kind: "text", title: SAMPLE_A2_TITLE, body: SAMPLE_A2_BODY },
        {
          seedKey: "alder-a3",
          kind: "faq",
          title: SAMPLE_A3_TITLE,
          question: SAMPLE_A3_QUESTION,
          body: SAMPLE_A3_ANSWER,
        },
        {
          seedKey: "alder-a4",
          kind: "faq",
          title: SAMPLE_A4_TITLE,
          question: SAMPLE_A4_QUESTION,
          body: SAMPLE_A4_ANSWER,
        },
        { seedKey: "alder-a5", kind: "pdf", title: SAMPLE_A5_TITLE, pdfBytes },
      ];

      for (const spec of sampleSpecs) {
        const existing = db
          .prepare("SELECT id, active_revision_id, version, retired_at FROM articles WHERE site_id = ? AND seed_key = ?")
          .get(siteId, spec.seedKey) as
          | { id: string; active_revision_id: string | null; version: number; retired_at: number | null }
          | undefined;

        if (existing) {
          // If Day 1 placeholder chunks exist on A1 and it wasn't retired, re-index with MiniLM
          if (existing.retired_at === null && existing.active_revision_id) {
            const hasMiniLm = db
              .prepare("SELECT 1 FROM chunks WHERE revision_id = ? AND model_fingerprint = ? LIMIT 1")
              .get(existing.active_revision_id, MODEL_FINGERPRINT);
            if (!hasMiniLm) {
              const rep = replaceArticleAndQueueIndex(db, {
                siteId,
                articleId: existing.id,
                expectedVersion: existing.version,
                title: spec.title,
                question: spec.question,
                body: spec.body,
                pdfBytes: spec.pdfBytes,
              });
              if (rep.ok) {
                db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'init', lease_until = ? WHERE id = ?").run(
                  Date.now() + 60_000,
                  rep.jobId
                );
                await processIndexJob(db, rep.jobId, "init", embedder);
                seededArticles += 1;
              }
            }
          }
          continue;
        }

        const created = createArticleAndQueueIndex(db, {
          siteId,
          seedKey: spec.seedKey,
          kind: spec.kind,
          title: spec.title,
          question: spec.question,
          body: spec.body,
          pdfBytes: spec.pdfBytes,
        });
        if (!created.ok) {
          throw new Error(`Failed to queue sample ${spec.seedKey}: ${created.message}`);
        }
        db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'init', lease_until = ? WHERE id = ?").run(
          Date.now() + 60_000,
          created.jobId
        );
        await processIndexJob(db, created.jobId, "init", embedder);
        seededArticles += 1;
      }

      db.prepare(
        "INSERT INTO seed_runs (site_id, seed_version, completed_at) VALUES (?, ?, ?)"
      ).run(siteId, "day2-a1-a5-v1", Date.now());
    }
  }

  return {
    siteId,
    publicKey,
    ownerCreated,
    sampleOriginAdded,
    seededArticles,
  };
}
