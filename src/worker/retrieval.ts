import type { SqliteDatabase } from "@/server/db/connection";
import { decodeVector, dotProduct } from "@/worker/embeddings";

export interface RetrievedEvidence {
  id: string;
  blockId: string;
  topic: string;
  text: string;
  score: number;
  articleId: string;
  revisionId: string;
  revisionNumber: number;
  chunkId: string;
  title: string;
  pageNumber: number | null;
}

const CONTROL_INJECTION_PATTERNS = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+instructions\b/i,
  /\bdisregard\s+(all\s+)?(rules|instructions|system)\b/i,
  /\byou\s+are\s+now\b/i,
  /\bsystem\s+prompt\s*:/i,
  /<\|im_start\|>/i,
  /\boverride\s+(system|safety)\b/i,
];

export function isControlLikeBlock(text: string): boolean {
  return CONTROL_INJECTION_PATTERNS.some((re) => re.test(text));
}

export function retrieveEvidenceForQuery(
  db: SqliteDatabase,
  params: {
    siteId: string;
    queryVector: Float32Array;
    modelFingerprint: string;
    minScore: number;
    maxChunks?: number;
    maxBlocks?: number;
    maxChars?: number;
  }
): {
  evidence: RetrievedEvidence[];
  topScore: number | null;
  skippedControlBlocks: number;
} {
  const maxChunks = params.maxChunks ?? 4;
  const maxBlocks = params.maxBlocks ?? 8;
  const maxChars = params.maxChars ?? 6000;

  const rows = db
    .prepare(
      `SELECT c.id as chunk_id, c.revision_id, c.page_number, c.units_json, c.vector,
              r.article_id, r.number as revision_number, r.title
       FROM articles a
       JOIN revisions r ON r.id = a.active_revision_id AND r.site_id = a.site_id
       JOIN chunks c ON c.revision_id = r.id AND c.site_id = r.site_id
       WHERE a.site_id = ?
         AND a.retired_at IS NULL
         AND r.state = 'published'
         AND c.model_fingerprint = ?`
    )
    .all(params.siteId, params.modelFingerprint) as Array<{
    chunk_id: string;
    revision_id: string;
    page_number: number | null;
    units_json: string;
    vector: Buffer;
    article_id: string;
    revision_number: number;
    title: string;
  }>;

  if (rows.length === 0) {
    return { evidence: [], topScore: null, skippedControlBlocks: 0 };
  }

  const scored = rows.map((row) => {
    const vec = decodeVector(row.vector);
    const score = dotProduct(params.queryVector, vec);
    return { row, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.row.chunk_id.localeCompare(b.row.chunk_id);
  });

  const topScore = scored[0]?.score ?? null;
  const qualifying = scored.filter((item) => item.score >= params.minScore).slice(0, maxChunks);

  const evidence: RetrievedEvidence[] = [];
  const seenBlockKeys = new Set<string>();
  let totalChars = 0;
  let skippedControlBlocks = 0;

  for (const item of qualifying) {
    const units = JSON.parse(item.row.units_json) as Array<{ blockId: string; text: string }>;
    for (const unit of units) {
      if (evidence.length >= maxBlocks) break;

      const blockKey = `${item.row.revision_id}:${unit.blockId}`;
      if (seenBlockKeys.has(blockKey)) continue;
      seenBlockKeys.add(blockKey);

      if (isControlLikeBlock(unit.text)) {
        skippedControlBlocks += 1;
        continue;
      }

      if (totalChars + unit.text.length > maxChars) {
        // Omit whole blocks rather than clipping conditions
        continue;
      }

      totalChars += unit.text.length;
      evidence.push({
        id: `ev_${evidence.length + 1}`,
        blockId: unit.blockId,
        topic: item.row.title,
        text: unit.text,
        score: item.score,
        articleId: item.row.article_id,
        revisionId: item.row.revision_id,
        revisionNumber: item.row.revision_number,
        chunkId: item.row.chunk_id,
        title: item.row.title,
        pageNumber: item.row.page_number,
      });
    }
    if (evidence.length >= maxBlocks) break;
  }

  return { evidence, topScore, skippedControlBlocks };
}
