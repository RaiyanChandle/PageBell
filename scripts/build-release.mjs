import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const VERSION = "1.0.0";
const ROOT_NAME = `pagebell-v${VERSION}`;
const DIST_DIR = path.resolve(process.cwd(), "dist");
const STAGE_DIR = path.join(DIST_DIR, ROOT_NAME);
const ZIP_PATH = path.join(DIST_DIR, `${ROOT_NAME}.zip`);
const SHA_PATH = path.join(DIST_DIR, `${ROOT_NAME}.zip.sha256`);

const ALLOWLIST = [
  ".dockerignore",
  ".env.example",
  ".gitignore",
  "CHANGELOG.md",
  "Dockerfile",
  "README.md",
  "compose.yaml",
  "eslint.config.mjs",
  "next.config.ts",
  "package.json",
  "package-lock.json",
  "postcss.config.mjs",
  "tailwind.config.ts",
  "tsconfig.json",
  "vitest.config.ts",
  "db",
  "models/manifest.json",
  "public",
  "sample",
  "scripts",
  "src",
  "tests",
  "widget",
];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === "node_modules" || entry === ".next" || entry.endsWith(".sqlite")) continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function assertNoSecrets(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      assertNoSecrets(full);
    } else if (entry.name === ".env" || entry.name.endsWith(".pem") || entry.name.endsWith(".key") || entry.name.endsWith(".sqlite")) {
      throw new Error(`Forbidden file in release stage: ${full}`);
    }
  }
}

function main() {
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.rmSync(ZIP_PATH, { force: true });
  fs.rmSync(SHA_PATH, { force: true });
  fs.mkdirSync(STAGE_DIR, { recursive: true });

  for (const rel of ALLOWLIST) {
    const src = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing allowlisted release item: ${rel}`);
    }
    copyRecursive(src, path.join(STAGE_DIR, rel));
  }

  assertNoSecrets(STAGE_DIR);

  if (process.platform === "win32") {
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Compress-Archive -Path '${STAGE_DIR}' -DestinationPath '${ZIP_PATH}' -Force`,
      ],
      { stdio: "inherit" }
    );
  } else {
    execFileSync("zip", ["-r", ZIP_PATH, ROOT_NAME], { cwd: DIST_DIR, stdio: "inherit" });
  }

  const zipBytes = fs.readFileSync(ZIP_PATH);
  const sha256 = crypto.createHash("sha256").update(zipBytes).digest("hex");
  fs.writeFileSync(SHA_PATH, `${sha256}  ${ROOT_NAME}.zip\n`, "utf8");

  fs.rmSync(STAGE_DIR, { recursive: true, force: true });

  console.log(
    JSON.stringify({
      event: "release.built",
      version: VERSION,
      zipPath: ZIP_PATH,
      sha256Path: SHA_PATH,
      sha256,
      bytes: zipBytes.byteLength,
    })
  );
}

main();
