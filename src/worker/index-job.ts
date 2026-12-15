import type { SqliteDatabase } from "@/server/db/connection";
import { buildArticleChunks } from "@/core/chunking";
import { generateId } from "@/server/security/crypto";
import { encodeVector, type LocalEmbedder } from "@/worker/embeddings";
import { extractPdfInSubprocess, type PdfExtractionResult } from "@/worker/pdf-runner";

export type PdfExtractorFn = (pdfBytes: Buffer) => Promise<PdfExtractionResult>;

export async function processIndexJob(
  db: SqliteDatabase,
  jobId: string,
  leaseOwner: string,
  embedder: LocalEmbedder,
  extractPdfFn: PdfExtractorFn = extractPdfInSubprocess
): Promise<void> {
  const job = db
    .prepare(
      `SELECT id, site_id, revision_id, state, lease_owner
       FROM jobs WHERE id = ? AND kind = 'index'`
    )
    .get(jobId) as
    | {
        id: string;
        site_id: string;
        revision_id: string;
        state: string;
        lease_owner: string | null;
      }
    | undefined;

  if (!job || job.state !== "running" || job.lease_owner !== leaseOwner) {
    return;
  }

  const rev = db
    .prepare(
      `SELECT r.id, r.article_id, r.title, r.question, r.body, r.state,
              a.kind, a.retired_at
       FROM revisions r
       JOIN articles a ON a.id = r.article_id AND a.site_id = r.site_id
       WHERE r.site_id = ? AND r.id = ?`
    )
    .get(job.site_id, job.revision_id) as
    | {
        id: string;
        article_id: string;
        title: string;
        question: string | null;
        body: string | null;
        state: string;
        kind: "faq" | "text" | "pdf";
        retired_at: number | null;
      }
    | undefined;

  if (!rev || rev.retired_at !== null || rev.state !== "indexing") {
    db.transaction(() => {
      db.prepare("DELETE FROM pending_uploads WHERE revision_id = ?").run(job.revision_id);
      db.prepare("UPDATE jobs SET state = 'canceled', updated_at = ? WHERE id = ?").run(
        Date.now(),
        job.id
      );
    })();
    return;
  }

  const failRevision = (errorCode: string) => {
    const now = Date.now();
    db.transaction(() => {
      db.prepare("DELETE FROM pending_uploads WHERE revision_id = ?").run(rev.id);
      db.prepare(
        "UPDATE revisions SET state = 'failed', error_code = ? WHERE id = ? AND state = 'indexing'"
      ).run(errorCode, rev.id);
      db.prepare("UPDATE jobs SET state = 'failed', error_code = ?, updated_at = ? WHERE id = ?").run(
        errorCode,
        now,
        job.id
      );
      db.prepare(
        `INSERT INTO events (site_id, audience, type, payload_json, created_at)
         VALUES (?, 'owner', 'article.changed', ?, ?)`
      ).run(
        job.site_id,
        JSON.stringify({ articleId: rev.article_id, revisionId: rev.id, state: "failed", errorCode }),
        now
      );
    })();
  };

  let pages: Array<{ pageNumber: number | null; text: string }> = [];
  let warning: string | null = null;
  let pagesJson: string | null = null;

  if (rev.kind === "pdf") {
    const upload = db
      .prepare("SELECT bytes FROM pending_uploads WHERE revision_id = ?")
      .get(rev.id) as { bytes: Buffer } | undefined;

    if (!upload) {
      failRevision("pdf_missing_upload");
      return;
    }

    const extracted = await extractPdfFn(upload.bytes);
    if (!extracted.ok) {
      failRevision(extracted.errorCode);
      return;
    }

    pages = extracted.pages;
    warning = extracted.warning;
    pagesJson = JSON.stringify(extracted.pages);
  } else {
    pages = [{ pageNumber: null, text: rev.body ?? "" }];
  }

  const built = buildArticleChunks({
    kind: rev.kind,
    title: rev.title,
    question: rev.question,
    pages,
    countTokens: embedder.countTokens,
  });

  if (built.chunks.length === 0) {
    failRevision("empty_content");
    return;
  }

  if (built.warnings.length > 0) {
    warning = [warning, ...built.warnings].filter(Boolean).join(" ");
  }

  const embeddedChunks: Array<{
    ordinal: number;
    pageNumber: number | null;
    text: string;
    unitsJson: string;
    tokenCount: number;
    vector: Buffer;
  }> = [];

  for (const chunk of built.chunks) {
    // Check if retired mid-indexing before continuing
    const stillActive = db
      .prepare("SELECT retired_at FROM articles WHERE id = ?")
      .get(rev.article_id) as { retired_at: number | null } | undefined;
    if (!stillActive || stillActive.retired_at !== null) {
      db.transaction(() => {
        db.prepare("DELETE FROM pending_uploads WHERE revision_id = ?").run(rev.id);
        db.prepare("UPDATE revisions SET state = 'retired' WHERE id = ?").run(rev.id);
        db.prepare("UPDATE jobs SET state = 'canceled', updated_at = ? WHERE id = ?").run(
          Date.now(),
          job.id
        );
      })();
      return;
    }

    const vec = await embedder.embed(chunk.embedInput);
    embeddedChunks.push({
      ordinal: chunk.ordinal,
      pageNumber: chunk.pageNumber,
      text: chunk.text,
      unitsJson: JSON.stringify(chunk.units),
      tokenCount: chunk.tokenCount,
      vector: encodeVector(vec),
    });
  }

  const now = Date.now();
  db.transaction(() => {
    const currentJob = db
      .prepare("SELECT lease_owner, state FROM jobs WHERE id = ?")
      .get(job.id) as { lease_owner: string | null; state: string } | undefined;
    const currentArticle = db
      .prepare("SELECT retired_at FROM articles WHERE id = ?")
      .get(rev.article_id) as { retired_at: number | null } | undefined;

    if (
      !currentJob ||
      currentJob.state !== "running" ||
      currentJob.lease_owner !== leaseOwner ||
      !currentArticle ||
      currentArticle.retired_at !== null
    ) {
      db.prepare("DELETE FROM pending_uploads WHERE revision_id = ?").run(rev.id);
      db.prepare("UPDATE jobs SET state = 'canceled', updated_at = ? WHERE id = ?").run(now, job.id);
      return;
    }

    for (const c of embeddedChunks) {
      db.prepare(
        `INSERT INTO chunks (id, site_id, revision_id, ordinal, page_number, text, units_json, token_count, model_fingerprint, vector)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        generateId("chk"),
        job.site_id,
        rev.id,
        c.ordinal,
        c.pageNumber,
        c.text,
        c.unitsJson,
        c.tokenCount,
        embedder.fingerprint,
        c.vector
      );
    }

    db.prepare(
      "UPDATE revisions SET state = 'superseded' WHERE article_id = ? AND state = 'published' AND id != ?"
    ).run(rev.article_id, rev.id);

    db.prepare(
      "UPDATE revisions SET state = 'published', pages_json = ?, warning = ?, published_at = ? WHERE id = ?"
    ).run(pagesJson, warning, now, rev.id);

    db.prepare(
      "UPDATE articles SET active_revision_id = ?, version = version + 1, updated_at = ? WHERE id = ?"
    ).run(rev.id, now, rev.article_id);

    db.prepare("DELETE FROM pending_uploads WHERE revision_id = ?").run(rev.id);
    db.prepare("UPDATE jobs SET state = 'completed', updated_at = ? WHERE id = ?").run(now, job.id);

    db.prepare(
      `INSERT INTO events (site_id, audience, type, payload_json, created_at)
       VALUES (?, 'owner', 'article.changed', ?, ?)`
    ).run(
      job.site_id,
      JSON.stringify({ articleId: rev.article_id, revisionId: rev.id, state: "published" }),
      now
    );
  })();
}
