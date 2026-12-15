import path from "node:path";
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

export const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
export const MODEL_REVISION = "751bff37182d3f1213fa05d7196b954e230abad9";
export const MODEL_FINGERPRINT = `${MODEL_ID}@${MODEL_REVISION}:q8:mean:l2:chunk180-v1`;
export const VECTOR_DIMS = 384;
export const VECTOR_BYTES = VECTOR_DIMS * 4;

export interface LocalEmbedder {
  fingerprint: string;
  countTokens(text: string): number;
  embed(text: string): Promise<Float32Array>;
}

let cachedEmbedder: Promise<LocalEmbedder> | null = null;
let cachedModelDir: string | null = null;

export function encodeVector(vec: Float32Array): Buffer {
  if (vec.length !== VECTOR_DIMS) {
    throw new Error(`Expected ${VECTOR_DIMS} dimensions, got ${vec.length}`);
  }
  let sumSq = 0;
  for (let i = 0; i < VECTOR_DIMS; i += 1) {
    const v = vec[i]!;
    if (!Number.isFinite(v)) {
      throw new Error("Vector contains non-finite value");
    }
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (Math.abs(norm - 1) > 0.02) {
    throw new Error(`Vector norm ${norm} is not near unit length`);
  }

  const buf = Buffer.allocUnsafe(VECTOR_BYTES);
  for (let i = 0; i < VECTOR_DIMS; i += 1) {
    buf.writeFloatLE(vec[i]!, i * 4);
  }
  return buf;
}

export function decodeVector(buf: Buffer): Float32Array {
  if (buf.byteLength !== VECTOR_BYTES) {
    throw new Error(`Invalid vector buffer length: ${buf.byteLength}`);
  }
  const vec = new Float32Array(VECTOR_DIMS);
  for (let i = 0; i < VECTOR_DIMS; i += 1) {
    vec[i] = buf.readFloatLE(i * 4);
  }
  return vec;
}

export function dotProduct(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < VECTOR_DIMS; i += 1) {
    sum += a[i]! * b[i]!;
  }
  return sum;
}

export async function getLocalEmbedder(
  modelDir = process.env.MODEL_DIR || path.resolve(process.cwd(), "models")
): Promise<LocalEmbedder> {
  const resolved = path.resolve(modelDir);
  if (cachedEmbedder && cachedModelDir === resolved) {
    return cachedEmbedder;
  }

  cachedModelDir = resolved;
  cachedEmbedder = (async () => {
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.localModelPath = resolved;

    const extractor: FeatureExtractionPipeline = await pipeline("feature-extraction", MODEL_ID, {
      dtype: "q8",
    });

    const tokenizer = extractor.tokenizer;

    return {
      fingerprint: MODEL_FINGERPRINT,
      countTokens(text: string): number {
        const encoded = tokenizer(text, { add_special_tokens: false, truncation: false }) as {
          input_ids?: { data?: ArrayLike<number | bigint>; size?: number };
        };
        return encoded.input_ids?.size ?? encoded.input_ids?.data?.length ?? text.split(/\s+/).length;
      },
      async embed(text: string): Promise<Float32Array> {
        const output = await extractor(text, { pooling: "mean", normalize: true });
        const raw = output.data as Float32Array;
        if (raw.length !== VECTOR_DIMS) {
          throw new Error(`Expected ${VECTOR_DIMS} embedding dims, got ${raw.length}`);
        }
        const copy = new Float32Array(VECTOR_DIMS);
        copy.set(raw);
        // Validate finite & near-unit norm
        encodeVector(copy);
        return copy;
      },
    };
  })();

  return cachedEmbedder;
}
