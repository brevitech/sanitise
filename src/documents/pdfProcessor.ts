import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ExtractedDocument, ExtractedPage, TextRectBox } from '../types/sanitise';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

export interface PdfExtractionOptions {
  enableOcrFallback?: boolean;
  onProgress?: (message: string, percent?: number) => void;
}

async function runOcrOnCanvas(
  canvas: HTMLCanvasElement,
  pageIndex: number,
  pageWidthPt: number,
  pageHeightPt: number,
  renderScale: number,
  pageCharOffset: number,
): Promise<{
  text: string;
  confidence: number;
  boxes: TextRectBox[];
}> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(canvas);
    const words = (
      result.data as unknown as {
        words?: Array<{
          text: string;
          bbox: { x0: number; y0: number; x1: number; y1: number };
        }>;
      }
    ).words;

    if (words && words.length > 0) {
      let pageText = '';
      const boxes: TextRectBox[] = [];
      let prevY = -1;

      for (const word of words) {
        const cleaned = word.text.trim();
        if (!cleaned) continue;

        if (pageText.length > 0) {
          const sameLine = prevY !== -1 && Math.abs(word.bbox.y0 - prevY) < 16 * renderScale;
          pageText += sameLine ? ' ' : '\n';
        }
        prevY = word.bbox.y0;

        const charStart = pageCharOffset + pageText.length;
        pageText += cleaned;
        const charEnd = pageCharOffset + pageText.length;

        const x = word.bbox.x0 / renderScale;
        const w = Math.max(4, (word.bbox.x1 - word.bbox.x0) / renderScale);
        const h = Math.max(8, (word.bbox.y1 - word.bbox.y0) / renderScale);
        const y = Math.max(0, pageHeightPt - word.bbox.y1 / renderScale);

        boxes.push({
          pageIndex,
          x: Math.min(x, pageWidthPt),
          y,
          width: w,
          height: h,
          charStart,
          charEnd,
          text: cleaned,
        });
      }

      return {
        text: pageText,
        confidence: result.data.confidence ?? 0,
        boxes,
      };
    }

    const fallbackText = result.data.text.trim();
    return {
      text: fallbackText,
      confidence: result.data.confidence ?? 0,
      boxes: [],
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Extracts text, line/item bounding boxes, and optional Tesseract OCR text from a PDF entirely in the browser.
 */
export async function extractPdfDocument(
  fileName: string,
  fileBytes: ArrayBuffer,
  options: PdfExtractionOptions = {},
): Promise<ExtractedDocument> {
  const { enableOcrFallback = true, onProgress } = options;
  const copyForPdfJs = new Uint8Array(fileBytes.slice(0));

  const loadingTask = pdfjsLib.getDocument({
    data: copyForPdfJs,
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const pages: ExtractedPage[] = [];
  const extractionWarnings: string[] = [];
  const usedOcrPages: number[] = [];

  let fullText = '';
  let hasComplexLayout = false;

  for (let p = 1; p <= pageCount; p++) {
    const pageIndex = p - 1;
    onProgress?.(
      `Extracting text from PDF page ${p} of ${pageCount}...`,
      Math.round((p / pageCount) * 80),
    );

    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    const items = textContent.items as PdfTextItemLike[];

    if (pages.length > 0 && fullText.length > 0) {
      fullText += '\n\n';
    }
    const pageCharOffset = fullText.length;

    let pageText = '';
    const textBoxes: TextRectBox[] = [];
    let lastBaselineY: number | null = null;
    let columnJumps = 0;

    for (const rawItem of items) {
      const str = rawItem.str ?? '';
      const transform = rawItem.transform ?? [1, 0, 0, 1, 0, 0];
      const tx = transform[4] ?? 0;
      const ty = transform[5] ?? 0;
      const fontHeight = Math.max(
        8,
        Math.hypot(transform[2] ?? 0, transform[3] ?? 11) || rawItem.height || 11,
      );
      const width = Math.max(2, rawItem.width ?? str.length * (fontHeight * 0.5));

      if (pageText.length > 0) {
        const yChanged = lastBaselineY !== null && Math.abs(ty - lastBaselineY) > fontHeight * 0.45;
        if (yChanged) {
          if (lastBaselineY !== null && ty > lastBaselineY + fontHeight * 2) {
            columnJumps++;
          }
          if (!pageText.endsWith('\n')) {
            pageText += '\n';
          }
        } else if (!pageText.endsWith(' ') && !pageText.endsWith('\n') && str && !str.startsWith(' ')) {
          pageText += ' ';
        }
      }

      if (str.length > 0) {
        const itemStart = pageCharOffset + pageText.length;
        pageText += str;
        const itemEnd = pageCharOffset + pageText.length;

        textBoxes.push({
          pageIndex,
          x: tx,
          y: ty - fontHeight * 0.2,
          width,
          height: fontHeight * 1.25,
          charStart: itemStart,
          charEnd: itemEnd,
          text: str,
        });
      }

      if (rawItem.hasEOL && !pageText.endsWith('\n')) {
        pageText += '\n';
      }
      lastBaselineY = ty;
    }

    if (columnJumps >= 2) {
      hasComplexLayout = true;
    }

    const alphaCount = (pageText.match(/[A-Za-z0-9]/g) ?? []).length;
    let usedOcr = false;
    let ocrConfidence: number | undefined;

    if (alphaCount < 20 && enableOcrFallback && typeof document !== 'undefined') {
      onProgress?.(`Page ${p} has little embedded text; running local OCR (Tesseract.js)...`);
      const renderScale = 2.0;
      const ocrViewport = page.getViewport({ scale: renderScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(ocrViewport.width);
      canvas.height = Math.ceil(ocrViewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: ocrViewport }).promise;
        const ocrRes = await runOcrOnCanvas(
          canvas,
          pageIndex,
          viewport.width,
          viewport.height,
          renderScale,
          pageCharOffset,
        );
        if (ocrRes.text.length > pageText.trim().length) {
          pageText = ocrRes.text;
          textBoxes.length = 0;
          textBoxes.push(...ocrRes.boxes);
          usedOcr = true;
          ocrConfidence = ocrRes.confidence;
          usedOcrPages.push(p);
          hasComplexLayout = true;
          extractionWarnings.push(
            `Page ${p} had sparse embedded text and was processed via browser OCR (${Math.round(
              ocrRes.confidence,
            )}% mean word confidence). Check extracted text carefully for OCR typos.`,
          );
        }
      }
    } else if (alphaCount < 20 && !enableOcrFallback) {
      extractionWarnings.push(
        `Page ${p} contains almost no selectable text (likely scanned image) and OCR fallback is disabled.`,
      );
    }

    fullText += pageText;
    const pageCharEnd = fullText.length;

    pages.push({
      pageIndex,
      widthPt: viewport.width,
      heightPt: viewport.height,
      text: pageText,
      charStart: pageCharOffset,
      charEnd: pageCharEnd,
      usedOcr,
      ocrConfidence,
      textBoxes,
    });
  }

  if (hasComplexLayout && usedOcrPages.length === 0) {
    extractionWarnings.push(
      'Multi-column or complex PDF positioning detected. Verify reading order and visual highlights before final export.',
    );
  }

  await pdfDoc.destroy();

  return {
    fileName,
    fileSizeBytes: fileBytes.byteLength,
    kind: 'pdf',
    fullText,
    pageCount,
    pages,
    extractionWarnings,
    usedOcrPages,
    originalBytes: fileBytes,
    hasComplexLayout,
  };
}
