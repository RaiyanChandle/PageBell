import path from "node:path";
import { z } from "zod";
import { normalizeOrigin } from "@/core/origins";

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const BaseEnvSchema = z.object({
  APP_ORIGIN: z
    .string()
    .min(1)
    .transform((val, ctx) => {
      const normalized = normalizeOrigin(val, { allowLocalHttp: true });
      if (!normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "APP_ORIGIN must be a valid HTTPS origin or local loopback HTTP origin",
        });
        return z.NEVER;
      }
      return normalized;
    }),
  SAMPLE_ORIGIN: z
    .string()
    .optional()
    .default("http://127.0.0.1:8080")
    .transform((val, ctx) => {
      const normalized = normalizeOrigin(val, { allowLocalHttp: true });
      if (!normalized) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "SAMPLE_ORIGIN must be a valid origin",
        });
        return z.NEVER;
      }
      return normalized;
    }),
  SEED_SAMPLE: z
    .string()
    .optional()
    .default("false")
    .transform((v) => v.toLowerCase() === "true"),
  SITE_TIMEZONE: z
    .string()
    .optional()
    .default("America/Los_Angeles")
    .refine(isValidTimeZone, "SITE_TIMEZONE must be a valid IANA time zone"),
  APP_SECRET: z
    .string()
    .min(32, "APP_SECRET must have at least 32 characters/bytes of entropy"),
  DB_PATH: z
    .string()
    .optional()
    .default(path.resolve(process.cwd(), "data", "pagebell.sqlite")),
  MODEL_DIR: z
    .string()
    .optional()
    .default(path.resolve(process.cwd(), "models")),
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).optional().default(0.25),
  USD_INPUT_PER_M: z.coerce.number().nonnegative().optional().default(0.3),
  USD_CACHED_PER_M: z.coerce.number().nonnegative().optional().default(0.03),
  USD_OUTPUT_PER_M: z.coerce.number().nonnegative().optional().default(2.5),
  PRICE_AS_OF: z.string().optional().default("2026-12-14"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).optional().default("info"),
});

export type AppConfig = z.infer<typeof BaseEnvSchema>;

export function getAppConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = BaseEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid server configuration: ${issues}`);
  }
  return parsed.data;
}

const BootstrapEnvSchema = z.object({
  OWNER_EMAIL: z.string().trim().email("OWNER_EMAIL must be a valid email address"),
  OWNER_PASSWORD: z
    .string()
    .min(14, "OWNER_PASSWORD must be at least 14 characters")
    .max(128, "OWNER_PASSWORD must be at most 128 characters"),
});

export function getBootstrapConfig(env: Record<string, string | undefined> = process.env) {
  const parsed = BootstrapEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid bootstrap configuration: ${issues}`);
  }
  return parsed.data;
}

const GeminiEnvSchema = z.object({
  GEMINI_API_KEY: z.string().min(10, "GEMINI_API_KEY is required"),
  GEMINI_BASE_URL: z
    .string()
    .optional()
    .default("https://generativelanguage.googleapis.com/v1beta")
    .refine(
      (url) => url === "https://generativelanguage.googleapis.com/v1beta",
      "GEMINI_BASE_URL must be https://generativelanguage.googleapis.com/v1beta"
    ),
  GEMINI_MODEL: z
    .string()
    .optional()
    .default("gemini-3.5-flash-lite")
    .refine(
      (m) => m === "gemini-3.5-flash-lite",
      "GEMINI_MODEL must be exact model ID gemini-3.5-flash-lite"
    ),
});

export type GeminiConfig = z.infer<typeof GeminiEnvSchema>;

export function getGeminiConfig(env: Record<string, string | undefined> = process.env): GeminiConfig {
  const parsed = GeminiEnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid Gemini configuration: ${issues}`);
  }
  return parsed.data;
}
