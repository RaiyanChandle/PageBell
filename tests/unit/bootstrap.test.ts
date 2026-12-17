import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { normalizeOrigin } from "@/core/origins";
import { getAppConfig } from "@/server/config/env";
import { openDatabase } from "@/server/db/connection";
import { bootstrapInstallation } from "@/server/bootstrap/init";
import { verifyPassword } from "@/server/security/crypto";
import { MODEL_FINGERPRINT, VECTOR_DIMS, type LocalEmbedder } from "@/worker/embeddings";

function makeStubEmbedder(): LocalEmbedder {
  const vec = new Float32Array(VECTOR_DIMS);
  vec[0] = 1;
  return {
    fingerprint: MODEL_FINGERPRINT,
    countTokens: (s) => s.split(/\s+/).filter(Boolean).length,
    embed: async () => new Float32Array(vec),
  };
}

const tempDirs: string[] = [];

function createTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pagebell-boot-"));
  tempDirs.push(dir);
  return path.join(dir, "boot.sqlite");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Origin validation and installation bootstrap (T13)", () => {
  it("normalizes valid origins and rejects invalid ones", () => {
    expect(normalizeOrigin("HTTPS://Shop.Example.COM:443")).toBe("https://shop.example.com");
    expect(normalizeOrigin("http://127.0.0.1:8080", { allowLocalHttp: true })).toBe(
      "http://127.0.0.1:8080"
    );
    expect(normalizeOrigin("http://shop.example.com", { allowLocalHttp: true })).toBeNull();
    expect(normalizeOrigin("https://*.example.com")).toBeNull();
    expect(normalizeOrigin("https://shop.example.com/path")).toBeNull();
    expect(normalizeOrigin("null")).toBeNull();
    expect(normalizeOrigin("https://user:pass@shop.example.com")).toBeNull();
  });

  it("provisions owner, origin, and A1 idempotently across restarts", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SAMPLE_ORIGIN: "http://127.0.0.1:8080",
      SEED_SAMPLE: "true",
      SITE_TIMEZONE: "America/Los_Angeles",
      APP_SECRET: "a".repeat(64),
      OWNER_EMAIL: "Owner@AlderBikes.Example",
      OWNER_PASSWORD: "correct horse battery staple",
    };

    try {
      const config = getAppConfig(env);
      const first = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });
      expect(first.publicKey).toBe("alder");
      expect(first.ownerCreated).toBe(true);
      expect(first.sampleOriginAdded).toBe(true);
      expect(first.seededArticles).toBe(5);

      const owner = db.prepare("SELECT email_normalized, password_hash FROM owners").get() as {
        email_normalized: string;
        password_hash: string;
      };
      expect(owner.email_normalized).toBe("owner@alderbikes.example");
      expect(owner.password_hash.startsWith("$argon2id$")).toBe(true);
      expect(await verifyPassword(owner.password_hash, env.OWNER_PASSWORD)).toBe(true);

      // Second run with a different password must NOT overwrite owner or duplicate A1
      const second = await bootstrapInstallation(
        db,
        config,
        {
          ...env,
          OWNER_PASSWORD: "a-different-password-12345",
        },
        { embedder: makeStubEmbedder() }
      );
      expect(second.ownerCreated).toBe(false);
      expect(second.sampleOriginAdded).toBe(false);
      expect(second.seededArticles).toBe(0);

      const articleCount = (db.prepare("SELECT COUNT(*) as c FROM articles").get() as { c: number }).c;
      const ownerCount = (db.prepare("SELECT COUNT(*) as c FROM owners").get() as { c: number }).c;
      expect(articleCount).toBe(5);
      expect(ownerCount).toBe(1);
    } finally {
      db.close();
    }
  }, 30_000);

  it("supports empty-business mode when SEED_SAMPLE is false", async () => {
    const db = openDatabase(createTempDbPath());
    const env = {
      APP_ORIGIN: "http://localhost:3000",
      SEED_SAMPLE: "false",
      SITE_TIMEZONE: "UTC",
      APP_SECRET: "b".repeat(64),
      OWNER_EMAIL: "admin@realshop.example",
      OWNER_PASSWORD: "another-strong-passphrase-1",
    };

    try {
      const config = getAppConfig(env);
      const res = await bootstrapInstallation(db, config, env, { embedder: makeStubEmbedder() });
      expect(res.publicKey).not.toBe("alder");
      expect(res.ownerCreated).toBe(true);
      expect(res.sampleOriginAdded).toBe(false);
      expect(res.seededArticles).toBe(0);

      const originCount = (db.prepare("SELECT COUNT(*) as c FROM allowed_origins").get() as { c: number }).c;
      const articleCount = (db.prepare("SELECT COUNT(*) as c FROM articles").get() as { c: number }).c;
      expect(originCount).toBe(0);
      expect(articleCount).toBe(0);
    } finally {
      db.close();
    }
  }, 30_000);
});
