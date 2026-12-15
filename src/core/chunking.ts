export interface AnswerBlock {
  blockId: string;
  text: string;
}

export interface BuiltChunk {
  ordinal: number;
  pageNumber: number | null;
  embedInput: string;
  text: string;
  units: AnswerBlock[];
  tokenCount: number;
}

export interface ChunkBuildResult {
  chunks: BuiltChunk[];
  warnings: string[];
}

export const TARGET_CHUNK_TOKENS = 180;
export const MAX_CHUNK_TOKENS = 256;
export const MAX_OVERLAP_TOKENS = 24;

export function normalizeKnowledgeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u200B\uFEFF]/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function splitIntoBlocks(
  rawText: string,
  countTokens: (s: string) => number,
  maxBlockTokens = 180
): { blocks: string[]; warnings: string[] } {
  const normalized = normalizeKnowledgeText(rawText);
  if (!normalized) {
    return { blocks: [], warnings: [] };
  }

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const blocks: string[] = [];
  const warnings: string[] = [];

  for (const para of paragraphs) {
    if (countTokens(para) <= maxBlockTokens) {
      blocks.push(para);
      continue;
    }

    // Split long paragraphs at complete sentence boundaries
    const sentences = para
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (sentences.length <= 1) {
      blocks.push(para);
      if (countTokens(para) > 230) {
        warnings.push("A long passage has no sentence boundary for safe splitting.");
      }
      continue;
    }

    let current = "";
    for (const sentence of sentences) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (current && countTokens(candidate) > maxBlockTokens) {
        blocks.push(current);
        current = sentence;
      } else {
        current = candidate;
      }
      if (countTokens(sentence) > 230) {
        warnings.push("A long sentence exceeds recommended chunk length.");
      }
    }
    if (current) {
      blocks.push(current);
    }
  }

  return { blocks, warnings };
}

export function buildArticleChunks(params: {
  kind: "faq" | "text" | "pdf";
  title: string;
  question?: string | null;
  pages: Array<{ pageNumber: number | null; text: string }>;
  countTokens: (s: string) => number;
}): ChunkBuildResult {
  const { kind, title, question, pages, countTokens } = params;
  const cleanTitle = normalizeKnowledgeText(title);
  const cleanQuestion = question ? normalizeKnowledgeText(question) : "";

  const prefix =
    kind === "faq" && cleanQuestion
      ? `${cleanTitle}\n${cleanQuestion}`
      : cleanTitle;

  const prefixTokens = countTokens(prefix) + 4; // reserve for special tokens
  const maxContentTokens = Math.max(40, MAX_CHUNK_TOKENS - prefixTokens);
  const targetContentTokens = Math.min(TARGET_CHUNK_TOKENS, maxContentTokens);

  const chunks: BuiltChunk[] = [];
  const warnings: string[] = [];
  let blockCounter = 0;

  for (const page of pages) {
    const { blocks, warnings: pageWarnings } = splitIntoBlocks(
      page.text,
      countTokens,
      Math.min(180, maxContentTokens)
    );
    warnings.push(...pageWarnings);

    const taggedBlocks: AnswerBlock[] = blocks.map((text) => {
      blockCounter += 1;
      return {
        blockId: `b${blockCounter}`,
        text,
      };
    });

    let i = 0;
    while (i < taggedBlocks.length) {
      const currentUnits: AnswerBlock[] = [];
      let contentTokens = 0;

      // Include up to 24 tokens of overlap from the previous chunk on the same page
      if (i > 0 && chunks.length > 0) {
        const prevChunk = chunks[chunks.length - 1]!;
        if (prevChunk.pageNumber === page.pageNumber && prevChunk.units.length > 0) {
          const lastPrev = prevChunk.units[prevChunk.units.length - 1]!;
          const overlapTokens = countTokens(lastPrev.text);
          if (overlapTokens <= MAX_OVERLAP_TOKENS) {
            currentUnits.push(lastPrev);
            contentTokens += overlapTokens;
          }
        }
      }

      while (i < taggedBlocks.length) {
        const blk = taggedBlocks[i]!;
        const blkTokens = countTokens(blk.text);
        if (
          currentUnits.length > 0 &&
          (contentTokens + blkTokens > targetContentTokens ||
            contentTokens + blkTokens > maxContentTokens)
        ) {
          break;
        }
        currentUnits.push(blk);
        contentTokens += blkTokens;
        i += 1;
        if (contentTokens >= targetContentTokens) {
          break;
        }
      }

      // Deduplicate in case overlap matched
      const dedupedUnits: AnswerBlock[] = [];
      const seenIds = new Set<string>();
      for (const u of currentUnits) {
        if (!seenIds.has(u.blockId)) {
          seenIds.add(u.blockId);
          dedupedUnits.push(u);
        }
      }

      const displayText = dedupedUnits.map((u) => u.text).join("\n\n");
      const embedInput = `${prefix}\n\n${displayText}`;
      const totalTokens = Math.min(MAX_CHUNK_TOKENS, countTokens(embedInput) + 2);

      chunks.push({
        ordinal: chunks.length,
        pageNumber: page.pageNumber,
        embedInput,
        text: displayText,
        units: dedupedUnits,
        tokenCount: totalTokens,
      });
    }
  }

  return { chunks, warnings };
}
