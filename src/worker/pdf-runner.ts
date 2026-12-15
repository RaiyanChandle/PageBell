import { spawn } from "node:child_process";
import path from "node:path";

export interface PdfExtractionSuccess {
  ok: true;
  pages: Array<{ pageNumber: number; text: string }>;
  warning: string | null;
}

export interface PdfExtractionFailure {
  ok: false;
  errorCode: string;
}

export type PdfExtractionResult = PdfExtractionSuccess | PdfExtractionFailure;

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const PDF_TIMEOUT_MS = 30_000;

export function extractPdfInSubprocess(
  pdfBytes: Buffer,
  timeoutMs = PDF_TIMEOUT_MS
): Promise<PdfExtractionResult> {
  if (pdfBytes.byteLength > MAX_PDF_BYTES) {
    return Promise.resolve({ ok: false, errorCode: "pdf_too_large" });
  }
  if (pdfBytes.byteLength < 5 || pdfBytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return Promise.resolve({ ok: false, errorCode: "pdf_invalid_header" });
  }

  return new Promise((resolve) => {
    const scriptPath = path.resolve(process.cwd(), "src", "worker", "pdf-extract.ts");
    const tsxBin = path.resolve(
      process.cwd(),
      "node_modules",
      ".bin",
      process.platform === "win32" ? "tsx.cmd" : "tsx"
    );

    // Strip all application secrets from subprocess environment (R07)
    const cleanEnv: NodeJS.ProcessEnv = {
      PATH: process.env.PATH || "",
      NODE_ENV: process.env.NODE_ENV || "production",
    };

    const child = spawn(tsxBin, [scriptPath], {
      env: cleanEnv,
      stdio: ["pipe", "pipe", "pipe"],
      shell: process.platform === "win32",
    });

    const stdoutChunks: Buffer[] = [];
    let settled = false;

    const finish = (result: PdfExtractionResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish({ ok: false, errorCode: "pdf_timeout" });
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.on("error", () => finish({ ok: false, errorCode: "pdf_subprocess_error" }));
    child.on("close", () => {
      try {
        const text = Buffer.concat(stdoutChunks).toString("utf8").trim();
        const parsed = JSON.parse(text) as PdfExtractionResult;
        finish(parsed);
      } catch {
        finish({ ok: false, errorCode: "pdf_corrupt" });
      }
    });

    child.stdin.write(pdfBytes);
    child.stdin.end();
  });
}
