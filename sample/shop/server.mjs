import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.SHOP_PORT || 8080);
const HOST = process.env.SHOP_HOST || "127.0.0.1";
const INDEX_FILE = process.env.SHOP_INDEX || "index.html";
const SHOP_DIR = path.resolve(process.cwd(), "sample", "shop");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".pdf": "application/pdf",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0] || "/";
  const relPath = urlPath === "/" ? INDEX_FILE : urlPath.replace(/^\/+/, "");
  const fullPath = path.resolve(SHOP_DIR, relPath);

  if (!fullPath.startsWith(SHOP_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(JSON.stringify({ event: "shop.listening", host: HOST, port: PORT }));
});
