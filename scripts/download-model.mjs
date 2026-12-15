import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MODEL_ID = "Xenova/all-MiniLM-L6-v2";
export const MODEL_REVISION = "751bff37182d3f1213fa05d7196b954e230abad9";

const FILES = [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "special_tokens_map.json",
  "vocab.txt",
  "onnx/model_quantized.onnx",
];

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function main() {
  const modelDir = path.resolve(process.env.MODEL_DIR || path.join(process.cwd(), "models"));
  const targetBase = path.join(modelDir, "Xenova", "all-MiniLM-L6-v2");
  const manifestPath = path.join(modelDir, "manifest.json");

  let existingManifest = null;
  if (fs.existsSync(manifestPath)) {
    existingManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  }

  const checksums = {};

  for (const rel of FILES) {
    const dest = path.join(targetBase, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    if (fs.existsSync(dest)) {
      const buf = fs.readFileSync(dest);
      const hash = sha256Buffer(buf);
      if (existingManifest?.files?.[rel] && existingManifest.files[rel] !== hash) {
        throw new Error(`Checksum mismatch for ${rel}`);
      }
      checksums[rel] = hash;
      continue;
    }

    const url = `https://huggingface.co/${MODEL_ID}/resolve/${MODEL_REVISION}/${rel}`;
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) {
      throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const hash = sha256Buffer(buf);
    if (existingManifest?.files?.[rel] && existingManifest.files[rel] !== hash) {
      throw new Error(`Downloaded checksum mismatch for ${rel}`);
    }
    fs.writeFileSync(dest, buf);
    checksums[rel] = hash;
  }

  const manifest = {
    modelId: MODEL_ID,
    revision: MODEL_REVISION,
    license: "Apache-2.0",
    files: checksums,
  };
  fs.mkdirSync(modelDir, { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(JSON.stringify({ event: "model.ready", modelDir, revision: MODEL_REVISION, fileCount: FILES.length }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
