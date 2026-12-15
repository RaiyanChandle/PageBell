import { z } from "zod";

export const AnswerUnitSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().min(1),
  })
  .strict();

export const AnswerResponseSchema = z
  .object({
    units: z.array(AnswerUnitSchema).max(3),
  })
  .strict();

export type AnswerUnit = z.infer<typeof AnswerUnitSchema>;
export type AnswerResponse = z.infer<typeof AnswerResponseSchema>;

export const MAX_MODEL_TEXT_BYTES = 64 * 1024;

/**
 * Incrementally parses JSON object items inside the top-level `"units": [...]` array
 * without using regexes on partial JSON. Emits each complete item as soon as its
 * closing `}` is reached.
 */
export class IncrementalUnitsParser {
  private buffer = "";
  private byteLength = 0;
  private scanIndex = 0;
  private inString = false;
  private escaped = false;
  private depth = 0;
  private foundUnitsKey = false;
  private inUnitsArray = false;
  private unitsArrayClosed = false;
  private itemStart = -1;
  private emittedCount = 0;

  push(fragment: string): AnswerUnit[] {
    const fragBytes = Buffer.byteLength(fragment, "utf8");
    if (this.byteLength + fragBytes > MAX_MODEL_TEXT_BYTES) {
      throw new Error("Model output exceeded 64 KiB cap");
    }
    this.byteLength += fragBytes;
    this.buffer += fragment;

    const newlyCompleted: AnswerUnit[] = [];

    while (this.scanIndex < this.buffer.length) {
      const ch = this.buffer[this.scanIndex]!;
      const idx = this.scanIndex;
      this.scanIndex += 1;

      if (this.inString) {
        if (this.escaped) {
          this.escaped = false;
          continue;
        }
        if (ch === "\\") {
          this.escaped = true;
          continue;
        }
        if (ch === '"') {
          this.inString = false;
          if (this.depth === 1 && !this.foundUnitsKey && !this.inUnitsArray) {
            // Check if the just-closed string is "units" followed by colon
            const before = this.buffer.slice(0, idx + 1);
            if (before.endsWith('"units"')) {
              this.foundUnitsKey = true;
            }
          }
        }
        continue;
      }

      if (ch === '"') {
        this.inString = true;
        continue;
      }

      if (ch === "{") {
        this.depth += 1;
        if (this.inUnitsArray && !this.unitsArrayClosed && this.depth === 2) {
          this.itemStart = idx;
        }
        continue;
      }

      if (ch === "}") {
        if (this.inUnitsArray && !this.unitsArrayClosed && this.depth === 2 && this.itemStart !== -1) {
          const itemJson = this.buffer.slice(this.itemStart, idx + 1);
          this.itemStart = -1;
          this.emittedCount += 1;
          if (this.emittedCount > 3) {
            throw new Error("Model output exceeded maximum of 3 units");
          }
          const parsedJson = JSON.parse(itemJson) as unknown;
          const validated = AnswerUnitSchema.parse(parsedJson);
          newlyCompleted.push(validated);
        }
        this.depth -= 1;
        continue;
      }

      if (ch === "[") {
        if (this.depth === 1 && this.foundUnitsKey && !this.inUnitsArray && !this.unitsArrayClosed) {
          this.inUnitsArray = true;
        }
        continue;
      }

      if (ch === "]") {
        if (this.depth === 1 && this.inUnitsArray) {
          this.inUnitsArray = false;
          this.unitsArrayClosed = true;
        }
        continue;
      }
    }

    return newlyCompleted;
  }

  finalize(): AnswerResponse {
    const parsed = JSON.parse(this.buffer) as unknown;
    return AnswerResponseSchema.parse(parsed);
  }

  get rawText(): string {
    return this.buffer;
  }
}

export interface PriceRates {
  usdInputPerM: number;
  usdCachedPerM: number;
  usdOutputPerM: number;
}

export interface NormalizedUsage {
  inputTokens: number | null;
  cachedTokens: number | null;
  outputTokens: number | null;
  thoughtTokens: number | null;
  totalTokens: number | null;
  usageState: "complete" | "incomplete" | "missing";
  estimatedUsdNanos: number | null;
}

export function computeUsageAndCost(
  raw: {
    inputTokens?: number | null;
    cachedTokens?: number | null;
    outputTokens?: number | null;
    thoughtTokens?: number | null;
    totalTokens?: number | null;
  } | null,
  rates: PriceRates
): NormalizedUsage {
  if (!raw) {
    return {
      inputTokens: null,
      cachedTokens: null,
      outputTokens: null,
      thoughtTokens: null,
      totalTokens: null,
      usageState: "missing",
      estimatedUsdNanos: null,
    };
  }

  const input = typeof raw.inputTokens === "number" ? raw.inputTokens : null;
  const cached = typeof raw.cachedTokens === "number" ? raw.cachedTokens : 0;
  const output = typeof raw.outputTokens === "number" ? raw.outputTokens : null;
  const thought = typeof raw.thoughtTokens === "number" ? raw.thoughtTokens : 0;
  const total = typeof raw.totalTokens === "number" ? raw.totalTokens : null;

  if (input === null || output === null || cached > input || input < 0 || output < 0 || cached < 0 || thought < 0) {
    return {
      inputTokens: input,
      cachedTokens: typeof raw.cachedTokens === "number" ? raw.cachedTokens : null,
      outputTokens: output,
      thoughtTokens: typeof raw.thoughtTokens === "number" ? raw.thoughtTokens : null,
      totalTokens: total,
      usageState: "incomplete",
      estimatedUsdNanos: null,
    };
  }

  // Rate is USD per 1,000,000 tokens -> 1 token = rate * 1,000 nanodollars
  const uncachedInput = input - cached;
  const inputNanosPerToken = Math.round(rates.usdInputPerM * 1000);
  const cachedNanosPerToken = Math.round(rates.usdCachedPerM * 1000);
  const outputNanosPerToken = Math.round(rates.usdOutputPerM * 1000);

  const estimatedUsdNanos =
    uncachedInput * inputNanosPerToken +
    cached * cachedNanosPerToken +
    (output + thought) * outputNanosPerToken;

  return {
    inputTokens: input,
    cachedTokens: cached,
    outputTokens: output,
    thoughtTokens: thought,
    totalTokens: total ?? input + output + thought,
    usageState: "complete",
    estimatedUsdNanos,
  };
}
