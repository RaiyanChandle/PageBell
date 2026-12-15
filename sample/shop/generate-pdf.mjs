import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function generateRepairPoliciesPdfBytes() {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  // Page 1
  const page1 = doc.addPage([612, 792]);
  page1.drawText("Alder Bicycle Works — Repair Policies", {
    x: 54,
    y: 720,
    size: 16,
    font: bold,
    color: rgb(0.12, 0.31, 0.37),
  });
  page1.drawText("Changing a booking", {
    x: 54,
    y: 676,
    size: 13,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  page1.drawText(
    "Email the workshop at least 24 hours before your appointment to cancel or reschedule a",
    { x: 54, y: 652, size: 11, font: regular, color: rgb(0.06, 0.09, 0.16) }
  );
  page1.drawText("booking. Include the booking name and the original appointment date.", {
    x: 54,
    y: 636,
    size: 11,
    font: regular,
    color: rgb(0.06, 0.09, 0.16),
  });

  // Page 2 (hard page break)
  const page2 = doc.addPage([612, 792]);
  page2.drawText("Collecting a repaired bicycle", {
    x: 54,
    y: 720,
    size: 13,
    font: bold,
    color: rgb(0.06, 0.09, 0.16),
  });
  page2.drawText(
    "To collect a repaired bicycle, bring the blue claim ticket issued at drop-off. A friend can",
    { x: 54, y: 696, size: 11, font: regular, color: rgb(0.06, 0.09, 0.16) }
  );
  page2.drawText("collect your bicycle if they bring the original blue claim ticket.", {
    x: 54,
    y: 680,
    size: 11,
    font: regular,
    color: rgb(0.06, 0.09, 0.16),
  });

  return doc.save();
}

async function main() {
  const outPath = path.resolve(process.cwd(), "sample", "shop", "repair-policies.pdf");
  const bytes = await generateRepairPoliciesPdfBytes();
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);
  console.log(JSON.stringify({ event: "sample.pdf.generated", outPath, bytes: bytes.byteLength }));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
