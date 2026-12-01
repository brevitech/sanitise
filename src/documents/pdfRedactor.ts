import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  EvaluatedDetection,
  ExtractedDocument,
  PdfExportMode,
  TextRectBox,
  VerificationResult,
} from '../types/sanitise';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface RedactedPdfOutput {
  pdfBytes: Uint8Array;
  exportMode: PdfExportMode;
  verification: VerificationResult;
  sanitisedText: string;
}

interface RedactionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function normalizeForMatch(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Produces a text string in which every REDACT detection span is physically replaced
 * by `[REDACTED:<LABEL>]` (original sensitive substring never appears in the returned text).
 */
export function buildSanitisedText(
  fullText: string,
  detections: readonly EvaluatedDetection[],
): string {
  const active = detections
    .filter((d) => d.finalAction === 'REDACT' && d.end > d.start)
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end);

  let out = '';
  let cursor = 0;
  for (const det of active) {
    if (det.start < cursor) continue;
    out += fullText.slice(cursor, det.start);
    out += `[REDACTED:${det.label}]`;
    cursor = det.end;
  }
  out += fullText.slice(cursor);
  return out;
}

function stripPdfMetadata(doc: PDFDocument): void {
  doc.setTitle('Sanitised Document');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('Brevitech Sanitise');
  doc.setProducer('Brevitech Sanitise');
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
}

function computePageRedactionRects(
  pageBoxes: readonly TextRectBox[],
  redactions: readonly EvaluatedDetection[],
): RedactionBox[] {
  const rects: RedactionBox[] = [];

  for (const red of redactions) {
    for (const box of pageBoxes) {
      if (box.charEnd <= red.start || box.charStart >= red.end) continue;

      const boxLen = Math.max(1, box.charEnd - box.charStart);
      const overlapStart = Math.max(box.charStart, red.start);
      const overlapEnd = Math.min(box.charEnd, red.end);

      const relStart = (overlapStart - box.charStart) / boxLen;
      const relEnd = (overlapEnd - box.charStart) / boxLen;

      const padX = 3;
      const padY = 2.5;
      const rx = box.x + box.width * relStart - padX;
      const rw = Math.max(8, box.width * (relEnd - relStart) + padX * 2);

      rects.push({
        x: rx,
        y: box.y - padY,
        width: rw,
        height: box.height + padY * 2,
      });
    }
  }

  return rects;
}

/**
 * Generates a permanently redacted PDF where original underlying text and metadata are eliminated.
 *
 * - For PDFs in `flattened-verified` mode (default): rasterizes every page onto a clean 2x canvas,
 *   destroys redacted glyph pixels with solid black blocks on the bitmap itself, and constructs a brand-new
 *   PDF from the flattened images with zero text operators, zero annotations, and stripped metadata.
 * - For DOCX or explicit `sanitised-text-pdf` mode: constructs a clean structured PDF solely from
 *   the already-sanitised text (`[REDACTED:<LABEL>]`), guaranteeing original sensitive strings are never written.
 */
export async function generateSanitisedPdf(
  doc: ExtractedDocument,
  detections: readonly EvaluatedDetection[],
  requestedMode: PdfExportMode,
): Promise<RedactedPdfOutput> {
  const redactions = detections.filter(
    (d) => d.finalAction === 'REDACT' && d.text.trim().length > 0,
  );
  const sanitisedText = buildSanitisedText(doc.fullText, detections);

  let effectiveMode: PdfExportMode = requestedMode;
  if (doc.kind === 'docx' || typeof document === 'undefined') {
    effectiveMode = 'sanitised-text-pdf';
  }

  let pdfBytes: Uint8Array;

  if (effectiveMode === 'flattened-verified') {
    pdfBytes = await buildFlattenedPdfFromOriginal(doc, redactions);
  } else {
    pdfBytes = await buildCleanTextPdf(sanitisedText, doc.pages[0]?.widthPt, doc.pages[0]?.heightPt);
  }

  const verification = await verifyRedactedPdf(pdfBytes, redactions, effectiveMode);

  return {
    pdfBytes,
    exportMode: effectiveMode,
    verification,
    sanitisedText,
  };
}

async function buildFlattenedPdfFromOriginal(
  doc: ExtractedDocument,
  redactions: readonly EvaluatedDetection[],
): Promise<Uint8Array> {
  const srcTask = pdfjsLib.getDocument({ data: new Uint8Array(doc.originalBytes.slice(0)) });
  const srcPdf = await srcTask.promise;
  const outPdf = await PDFDocument.create();
  stripPdfMetadata(outPdf);

  try {
    const scale = 2.0;
    for (let p = 1; p <= srcPdf.numPages; p++) {
      const pageIndex = p - 1;
      const srcPage = await srcPdf.getPage(p);
      const viewport = srcPage.getViewport({ scale });
      const baseViewport = srcPage.getViewport({ scale: 1.0 });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Failed to acquire 2D canvas context for permanent PDF flattening.');
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await srcPage.render({ canvasContext: ctx, viewport }).promise;

      const extractedPage = doc.pages[pageIndex];
      const rects = extractedPage
        ? computePageRedactionRects(extractedPage.textBoxes, redactions)
        : [];

      // Permanently overwrite pixel data in bitmap before PDF serialization
      ctx.fillStyle = '#020617';
      for (const rect of rects) {
        const cx = rect.x * scale;
        const cy = (baseViewport.height - (rect.y + rect.height)) * scale;
        const cw = rect.width * scale;
        const ch = rect.height * scale;
        ctx.fillRect(cx, cy, cw, ch);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!blob) {
        throw new Error(`Failed to encode flattened page ${p} image.`);
      }
      const imgBytes = new Uint8Array(await blob.arrayBuffer());
      const embedded = await outPdf.embedPng(imgBytes);
      const outPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
      outPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
    }

    return await outPdf.save();
  } finally {
    await srcPdf.destroy();
  }
}

function wrapTextForPdf(text: string, maxCharsPerLine: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    const words = paragraph.split(/(\s+)/);
    let current = '';
    for (const part of words) {
      if ((current + part).length > maxCharsPerLine && current.trim().length > 0) {
        lines.push(current.trimEnd());
        current = part.trimStart();
      } else {
        current += part;
      }
    }
    if (current.trim().length > 0) {
      lines.push(current.trimEnd());
    }
  }
  return lines;
}

/**
 * Sanitizes characters not representable in WinAnsi (StandardFonts.Helvetica) cleanly
 * so pdf-lib never throws encoding errors on Unicode punctuation or symbols.
 */
function toWinAnsiSafe(line: string): string {
  return line
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '?');
}

export async function buildCleanTextPdf(
  sanitisedText: string,
  pageWidth = 595.28,
  pageHeight = 841.89,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  stripPdfMetadata(pdfDoc);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const margin = 52;
  const fontSize = 10.5;
  const lineHeight = 15;
  const usableWidth = pageWidth - margin * 2;
  const maxCharsPerLine = Math.max(48, Math.floor(usableWidth / (fontSize * 0.52)));
  const lines = wrapTextForPdf(sanitisedText, maxCharsPerLine);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  for (const rawLine of lines) {
    if (y < margin + lineHeight) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    const safeLine = toWinAnsiSafe(rawLine);
    if (safeLine.length > 0) {
      page.drawText(safeLine, {
        x: margin,
        y,
        size: fontSize,
        font,
        color: rgb(0.06, 0.09, 0.16),
      });
    }
    y -= lineHeight;
  }

  return await pdfDoc.save();
}

/**
 * Re-opens the generated PDF with PDF.js, extracts all selectable text AND document metadata,
 * and asserts that zero REDACT items remain anywhere in text or metadata.
 */
export async function verifyRedactedPdf(
  pdfBytes: Uint8Array,
  redactions: readonly EvaluatedDetection[],
  exportMode: PdfExportMode,
): Promise<VerificationResult> {
  const checkedAtIso = new Date().toISOString();
  const task = pdfjsLib.getDocument({ data: new Uint8Array(pdfBytes.slice(0)) });
  const pdf = await task.promise;

  let extractedFullText = '';
  const metadataStrings: string[] = [];

  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const pageStr = tc.items
        .map((it) => ('str' in it && typeof it.str === 'string' ? it.str : ''))
        .join(' ');
      extractedFullText += (extractedFullText ? '\n' : '') + pageStr;
    }

    const meta = await pdf.getMetadata().catch(() => null);
    if (meta?.info && typeof meta.info === 'object') {
      for (const [k, v] of Object.entries(meta.info as Record<string, unknown>)) {
        if (k === 'Producer' || k === 'Creator' || k === 'Title') continue;
        if (typeof v === 'string' && v.trim()) {
          metadataStrings.push(v);
        }
      }
    }
  } finally {
    await pdf.destroy();
  }

  const normalizedExtracted = normalizeForMatch(
    [extractedFullText, ...metadataStrings].join(' '),
  );

  const leakedTerms: VerificationResult['leakedTerms'] = [];
  for (const red of redactions) {
    const needle = normalizeForMatch(red.text);
    // Avoid trivial single-character punctuation false matches; verify all alphanumeric / >=2-char spans
    if (needle.length < 2) continue;
    let idx = normalizedExtracted.indexOf(needle);
    let count = 0;
    while (idx !== -1) {
      count++;
      idx = normalizedExtracted.indexOf(needle, idx + needle.length);
    }
    if (count > 0) {
      leakedTerms.push({
        detectionId: red.id,
        label: red.label,
        text: red.text,
        occurrences: count,
      });
    }
  }

  const metadataStripped = metadataStrings.every((s) => s.trim().length === 0);
  const passed = leakedTerms.length === 0;

  const notes: string[] = [];
  if (exportMode === 'flattened-verified') {
    notes.push(
      'Exported via Flattened Safe PDF: pages rendered as bitmaps with redacted glyphs destroyed before serialization (no selectable underlying text layer).',
    );
  } else {
    notes.push(
      'Exported via Clean Sanitised Text PDF: rebuilt solely from post-redaction text with [REDACTED:<LABEL>] markers.',
    );
  }
  if (!metadataStripped) {
    notes.push('Warning: non-empty residual metadata fields were detected during verification.');
  }
  if (passed) {
    notes.push(
      `PDF.js re-extraction verified ${redactions.length} REDACT item(s) absent from output text layer and metadata.`,
    );
  } else {
    notes.push(
      `VERIFICATION FAILED: ${leakedTerms.length} redacted item(s) still appeared in extracted PDF output.`,
    );
  }

  return {
    passed,
    checkedAtIso,
    extractedTextLength: extractedFullText.length,
    leakedTerms,
    metadataStripped,
    exportMode,
    notes,
  };
}
