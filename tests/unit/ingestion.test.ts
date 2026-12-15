import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { afterEach, describe, expect, it } from "vitest";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import {
  createArticleAndQueueIndex,
  replaceArticleAndQueueIndex,
  retireArticle,
} from "@/server/knowledge/service";
import { getLocalEmbedder } from "@/worker/embeddings";
import { processIndexJob } from "@/worker/index-job";
import { extractPdfInSubprocess } from "@/worker/pdf-runner";

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-ing-"));
  tempDirs.push(dir);
  return path.join(dir, "ing.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Three ingestion paths & A1-A5 seed (T22, V01, V05, V06)", () => {
  it("seeds A1-A5 with real MiniLM embeddings and extracts page 2 of repair-policies.pdf", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "true",
      SITE_TIMEZONE: "America/Los_Angeles",
      APP_SECRET: "d".repeat(64),
      OWNER_EMAIL: "owner@alderbikes.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env);
      expect(boot.seededArticles).toBe(5);

      const a5Chunks = db
        .prepare(
          `SELECT c.page_number, c.text
           FROM articles a
           JOIN chunks c ON c.revision_id = a.active_revision_id
           WHERE a.site_id = ? AND a.seed_key = 'alder-a5'
           ORDER BY c.page_number ASC`
        )
        .all(boot.siteId) as Array<{ page_number: number | null; text: string }>;

      expect(a5Chunks.length).toBe(2);
      expect(a5Chunks[0]!.page_number).toBe(1);
      expect(a5Chunks[0]!.text).toContain("24 hours");
      expect(a5Chunks[1]!.page_number).toBe(2);
      expect(a5Chunks[1]!.text).toContain("blue claim ticket");

      // Pending uploads must be cleaned up after indexing
      const pendingCount = (db.prepare("SELECT COUNT(*) as c FROM pending_uploads").get() as { c: number }).c;
      expect(pendingCount).toBe(0);
    } finally {
      db.close();
    }
  }, 30_000);

  it("handles invalid PDFs, failed replacements preserving prior revision, and retirement", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "UTC",
      APP_SECRET: "e".repeat(64),
      OWNER_EMAIL: "owner@realshop.example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const boot = await bootstrapInstallation(db, config, env);
      const embedder = await getLocalEmbedder(config.MODEL_DIR);

      // 1. Create a valid 2-page PDF where page 1 is blank and page 2 has text
      const pdfDoc = await PDFDocument.create();
      pdfDoc.addPage([612, 792]); // blank page 1
      const p2 = pdfDoc.addPage([612, 792]);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      p2.drawText("Warranty covers frame defects for two years.", { x: 50, y: 700, size: 12, font });
      const mixedPdfBytes = Buffer.from(await pdfDoc.save());

      const created = createArticleAndQueueIndex(db, {
        siteId: boot.siteId,
        kind: "pdf",
        title: "Warranty policy",
        pdfBytes: mixedPdfBytes,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'w1', lease_until = ? WHERE id = ?").run(
        Date.now() + 30_000,
        created.jobId
      );
      await processIndexJob(db, created.jobId, "w1", embedder);

      const artAfterCreate = db
        .prepare("SELECT active_revision_id, version FROM articles WHERE id = ?")
        .get(created.articleId) as { active_revision_id: string; version: number };
      const rev1 = db
        .prepare("SELECT state, warning FROM revisions WHERE id = ?")
        .get(created.revisionId) as { state: string; warning: string | null };

      expect(rev1.state).toBe("published");
      expect(rev1.warning).toContain("1");
      expect(artAfterCreate.active_revision_id).toBe(created.revisionId);

      // 2. Replace with corrupt PDF -> replacement fails, prior revision remains live!
      const corruptBytes = Buffer.from("%PDF-1.4\nnot-a-valid-pdf-body");
      const replaced = replaceArticleAndQueueIndex(db, {
        siteId: boot.siteId,
        articleId: created.articleId,
        expectedVersion: artAfterCreate.version,
        title: "Warranty policy",
        pdfBytes: corruptBytes,
      });
      expect(replaced.ok).toBe(true);
      if (!replaced.ok) return;

      db.prepare("UPDATE jobs SET state = 'running', lease_owner = 'w1', lease_until = ? WHERE id = ?").run(
        Date.now() + 30_000,
        replaced.jobId
      );
      await processIndexJob(db, replaced.jobId, "w1", embedder);

      const artAfterFail = db
        .prepare("SELECT active_revision_id, version FROM articles WHERE id = ?")
        .get(created.articleId) as { active_revision_id: string; version: number };
      const rev2 = db
        .prepare("SELECT state, error_code FROM revisions WHERE id = ?")
        .get(replaced.revisionId) as { state: string; error_code: string | null };

      expect(rev2.state).toBe("failed");
      expect(rev2.error_code).toBe("pdf_corrupt");
      expect(artAfterFail.active_revision_id).toBe(created.revisionId); // rev1 still live!
      expect((db.prepare("SELECT COUNT(*) as c FROM pending_uploads").get() as { c: number }).c).toBe(0);

      // 3. Reject non-PDF bytes at extraction boundary
      const badHeader = await extractPdfInSubprocess(Buffer.from("hello world"));
      expect(badHeader).toEqual({ ok: false, errorCode: "pdf_invalid_header" });

      // 4. Retire article clears active pointer
      const retired = retireArticle(db, {
        siteId: boot.siteId,
        articleId: created.articleId,
        expectedVersion: artAfterFail.version,
      });
      expect(retired.ok).toBe(true);
      const artRetired = db
        .prepare("SELECT active_revision_id, retired_at FROM articles WHERE id = ?")
        .get(created.articleId) as { active_revision_id: string | null; retired_at: number | null };
      expect(artRetired.active_revision_id).toBeNull();
      expect(artRetired.retired_at).not.toBeNull();
    } finally {
      db.close();
    }
  }, 30_000);
});
