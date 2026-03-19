// PDF text extraction with pdf.js primary, Tesseract.js OCR fallback.
// extractText(arrayBuffer, onProgress) → Promise<{ text, pageWarning, usedOcr }>
// onProgress({ stage, percent }) for UI updates
// Tesseract.js is loaded lazily — only fetched when OCR is needed.

import * as pdfjsLib from "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.2.67/pdf.worker.min.mjs";

const MIN_TEXT_CHARS = 20; // per-page threshold for OCR fallback
const MAX_PAGES = 20;
const OCR_SCALE = 2; // 2x scale ≈ 300 DPI

async function loadTesseract() {
  // Dynamically load Tesseract.js only when needed
  if (window.Tesseract) return window.Tesseract;
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error("Failed to load Tesseract.js"));
    document.head.appendChild(script);
  });
}

export async function extractText(arrayBuffer, onProgress = () => {}) {

  onProgress({ stage: "loading", percent: 0 });

  let pdf;
  try {
    pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  } catch (err) {
    if (err.name === "PasswordException") {
      throw new Error("password-protected");
    }
    throw new Error("unreadable");
  }

  const numPages = Math.min(pdf.numPages, MAX_PAGES);
  const pageWarning = pdf.numPages > MAX_PAGES;

  // Phase 1: Try pdf.js text extraction for all pages
  onProgress({ stage: "extracting", percent: 0 });
  const pageTexts = [];
  const ocrPages = [];

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((item) => item.str).join(" ");
    const nonWhitespace = text.replace(/\s/g, "").length;

    if (nonWhitespace >= MIN_TEXT_CHARS) {
      pageTexts.push(text);
    } else {
      pageTexts.push(null); // placeholder — needs OCR
      ocrPages.push({ pageNum: i, page });
    }

    onProgress({
      stage: "extracting",
      percent: Math.round((i / numPages) * 100),
    });
  }

  // Phase 2: OCR fallback for pages that need it (lazy-loads Tesseract.js)
  if (ocrPages.length > 0) {
    onProgress({ stage: "ocr-loading", percent: 0 });
    const Tesseract = await loadTesseract();
    const worker = await Tesseract.createWorker("eng");

    for (let j = 0; j < ocrPages.length; j++) {
      const { pageNum, page } = ocrPages[j];
      onProgress({
        stage: "ocr",
        percent: Math.round((j / ocrPages.length) * 100),
        pageNum,
        totalOcrPages: ocrPages.length,
      });

      // Render page to canvas
      const viewport = page.getViewport({ scale: OCR_SCALE });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport }).promise;

      // Run OCR
      const { data } = await worker.recognize(canvas);
      pageTexts[pageNum - 1] = data.text;
    }

    await worker.terminate();
  }

  onProgress({ stage: "done", percent: 100 });

  return {
    text: pageTexts.filter(Boolean).join("\n\n"),
    pageWarning,
    usedOcr: ocrPages.length > 0,
  };
}
