import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const MAX_PAGES = 50;
const MAX_CHARS = 100_000;

interface ExtractedPage {
  pageNumber: number;
  text: string;
}

function reconstructPageText(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  const lines: string[] = [];
  let currentLine = "";

  for (const item of items) {
    const str = item.str ?? "";
    if (str) {
      currentLine += (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str;
    }
    if (item.hasEOL) {
      lines.push(currentLine.trim());
      currentLine = "";
    }
  }
  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function main() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  const input = Buffer.concat(chunks);
  if (input.byteLength < 5 || input.subarray(0, 5).toString("ascii") !== "%PDF-") {
    console.log(JSON.stringify({ ok: false, errorCode: "pdf_invalid_header" }));
    return;
  }

  let doc;
  try {
    const loadingTask = getDocument({
      data: new Uint8Array(input),
      disableAutoFetch: true,
      useSystemFonts: false,
      verbosity: 0,
    });
    doc = await loadingTask.promise;
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const msg = err instanceof Error ? err.message : "";
    if (name === "PasswordException" || /password|encrypted/i.test(msg)) {
      console.log(JSON.stringify({ ok: false, errorCode: "pdf_encrypted" }));
      return;
    }
    console.log(JSON.stringify({ ok: false, errorCode: "pdf_corrupt" }));
    return;
  }

  try {
    if (doc.numPages > MAX_PAGES) {
      console.log(JSON.stringify({ ok: false, errorCode: "pdf_too_many_pages" }));
      return;
    }

    const pages: ExtractedPage[] = [];
    const blankPages: number[] = [];
    let totalChars = 0;

    for (let p = 1; p <= doc.numPages; p += 1) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const text = reconstructPageText(
        content.items as Array<{ str?: string; hasEOL?: boolean }>
      );

      if (!text) {
        blankPages.push(p);
        continue;
      }

      totalChars += text.length;
      if (totalChars > MAX_CHARS) {
        console.log(JSON.stringify({ ok: false, errorCode: "pdf_too_many_chars" }));
        return;
      }

      pages.push({ pageNumber: p, text });
    }

    if (pages.length === 0) {
      console.log(JSON.stringify({ ok: false, errorCode: "pdf_no_text" }));
      return;
    }

    const warning =
      blankPages.length > 0
        ? `Skipped blank or image-only pages: ${blankPages.join(", ")}`
        : null;

    console.log(JSON.stringify({ ok: true, pages, warning }));
  } finally {
    try {
      await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
    } catch {
      // ignore pdfjs cleanup errors after extraction
    }
  }
}

main().catch(() => {
  console.log(JSON.stringify({ ok: false, errorCode: "pdf_corrupt" }));
  process.exit(1);
});
