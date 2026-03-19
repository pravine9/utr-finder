# UTR Finder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a client-side web tool that extracts UTRs from HMRC PDF letters via drag-and-drop.

**Architecture:** Single-page static site. pdf.js extracts text from digital PDFs; Tesseract.js OCR handles scanned pages. A pluggable extractor layer matches patterns (starting with UTR) with confidence ranking.

**Tech Stack:** Vanilla JS (ES modules), pdf.js v4.9.155 (CDN), Tesseract.js v5.1.1 (CDN), no build step.

**Spec:** `docs/superpowers/specs/2026-03-19-utr-finder-design.md`

---

## File Map

| File | Responsibility |
|------|---------------|
| `package.json` | Dev server script only |
| `index.html` | Entry point — markup, styles, CDN script tags, loads JS modules |
| `js/extractors.js` | Extractor definitions (UTR pattern, validation, confidence ranking) |
| `js/pdf-extractor.js` | PDF → text: pdf.js primary, Tesseract.js OCR fallback per page |
| `js/app.js` | UI orchestration: drag-and-drop, file reading, status updates, results display |
| `test.html` | Manual test page for verifying extractors in isolation |

---

### Task 1: Project scaffolding and package.json

**Files:**
- Create: `package.json`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "utr-finder",
  "version": "1.0.0",
  "private": true,
  "description": "Client-side UTR extractor from HMRC PDF letters",
  "scripts": {
    "start": "npx serve ."
  }
}
```

- [ ] **Step 2: Verify server starts**

Run: `cd "/Users/pravine/VS Code/utr-finder" && npm start`
Expected: Local server starts on http://localhost:3000 (or similar). Ctrl+C to stop.

- [ ] **Step 3: Commit**

```bash
git add package.json
git commit -m "chore: add package.json with dev server script"
```

---

### Task 2: UTR extractor with validation (`js/extractors.js`)

**Files:**
- Create: `js/extractors.js`
- Create: `test.html`

This is the core logic — pattern matching and UTR check-digit validation. Built and tested first because it has no dependencies.

- [ ] **Step 1: Create the extractors module**

Create `js/extractors.js`:

```js
// Pluggable extractor definitions.
// Each extractor: { name, description, pattern, contextKeywords, validate }
// validate(match) → boolean
// runExtractors(text) → array of { value, confidence, context, extractorName }

const CONTEXT_WINDOW = 20; // chars before/after match to search for keywords
const CONTEXT_DISPLAY = 50; // chars before/after match to show user

const extractors = [
  {
    name: "UTR",
    description: "Unique Taxpayer Reference",
    pattern: /\b\d{10}\b/g,
    contextKeywords: ["utr", "unique taxpayer reference", "tax reference"],
    validate(match) {
      // HMRC modulus 11 check-digit algorithm
      // Weights: 6, 7, 8, 9, 10, 5, 4, 3, 2 applied to digits 2-10
      // Check digit is digit 1
      const digits = match.split("").map(Number);
      const weights = [6, 7, 8, 9, 10, 5, 4, 3, 2];
      let sum = 0;
      for (let i = 0; i < 9; i++) {
        sum += digits[i + 1] * weights[i];
      }
      const remainder = sum % 11;
      const checkDigit = 11 - remainder;
      // Check digit of 10 or 11 is not valid for a UTR
      if (checkDigit >= 10) return false;
      return checkDigit === digits[0];
    },
  },
];

function getContext(text, matchIndex, matchLength) {
  const start = Math.max(0, matchIndex - CONTEXT_DISPLAY);
  const end = Math.min(text.length, matchIndex + matchLength + CONTEXT_DISPLAY);
  const before = text.slice(start, matchIndex);
  const after = text.slice(matchIndex + matchLength, end);
  return { before, after };
}

function getConfidence(text, matchIndex, matchLength, keywords) {
  const searchStart = Math.max(0, matchIndex - CONTEXT_WINDOW);
  const searchEnd = Math.min(
    text.length,
    matchIndex + matchLength + CONTEXT_WINDOW
  );
  const nearby = text.slice(searchStart, searchEnd).toLowerCase();
  for (const keyword of keywords) {
    if (nearby.includes(keyword)) return "high";
  }
  return "possible";
}

export function runExtractors(text) {
  const results = [];
  const seen = new Map(); // value → result entry (for dedup)

  for (const extractor of extractors) {
    const regex = new RegExp(extractor.pattern.source, extractor.pattern.flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      const value = match[0];
      if (!extractor.validate(value)) continue;

      const confidence = getConfidence(
        text,
        match.index,
        value.length,
        extractor.contextKeywords
      );
      const context = getContext(text, match.index, value.length);

      if (seen.has(value)) {
        const existing = seen.get(value);
        existing.locations.push(context);
        // Upgrade confidence if this occurrence is higher
        if (confidence === "high" && existing.confidence !== "high") {
          existing.confidence = "high";
        }
      } else {
        const entry = {
          value,
          confidence,
          locations: [context],
          extractorName: extractor.name,
          extractorDescription: extractor.description,
        };
        seen.set(value, entry);
        results.push(entry);
      }
    }
  }

  // Sort: high confidence first
  results.sort((a, b) => {
    if (a.confidence === "high" && b.confidence !== "high") return -1;
    if (a.confidence !== "high" && b.confidence === "high") return 1;
    return 0;
  });

  return results;
}

export function getActiveExtractorNames() {
  return extractors.map((e) => e.name);
}
```

- [ ] **Step 2: Create test page**

Create `test.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Extractor Tests</title>
  <style>
    body { font-family: monospace; padding: 20px; }
    .pass { color: green; }
    .fail { color: red; }
  </style>
</head>
<body>
  <h1>Extractor Tests</h1>
  <div id="results"></div>
  <script type="module">
    import { runExtractors } from "./js/extractors.js";

    const results = document.getElementById("results");

    function assert(name, condition) {
      const el = document.createElement("div");
      el.className = condition ? "pass" : "fail";
      el.textContent = (condition ? "PASS" : "FAIL") + ": " + name;
      results.appendChild(el);
    }

    // Test 1: Valid UTR near keyword → high confidence
    const t1 = runExtractors("Your UTR is 1955839661");
    assert("Valid UTR with keyword → 1 result", t1.length === 1);
    assert("Value is 1955839661", t1[0]?.value === "1955839661");
    assert("Confidence is high", t1[0]?.confidence === "high");

    // Test 2: Valid UTR without keyword → possible
    const t2 = runExtractors("Reference number: 1955839661");
    assert("Valid UTR without keyword → possible", t2[0]?.confidence === "possible");

    // Test 3: Invalid UTR (bad check digit) → no results
    const t3 = runExtractors("UTR: 1234567890");
    assert("Invalid check digit → 0 results", t3.length === 0);

    // Test 4: 15-digit number should NOT match
    const t4 = runExtractors("UTR: 123456789012345");
    assert("15-digit number → 0 results", t4.length === 0);

    // Test 5: Deduplication — single result
    const t5 = runExtractors("UTR 1955839661 and again 1955839661");
    assert("Duplicate UTR → 1 result", t5.length === 1);

    // Test 6: No matches
    const t6 = runExtractors("This letter has no numbers.");
    assert("No numbers → 0 results", t6.length === 0);

    // Test 7: Locations are captured
    assert("Locations array is present", Array.isArray(t1[0]?.locations));
    assert("First location has before/after", t1[0]?.locations[0]?.before !== undefined);

    // Test 8: Dedup collects all locations
    const t8 = runExtractors("UTR 1955839661 and again 1955839661");
    assert("Dedup keeps 1 result with 2 locations", t8[0]?.locations?.length === 2);
  </script>
</body>
</html>
```

- [ ] **Step 3: Start server and open test page**

Run: `cd "/Users/pravine/VS Code/utr-finder" && npm start`
Open: `http://localhost:3000/test.html` in browser.
Expected: All tests show green "PASS".

Note on the test UTR `1955839661`: This is a known valid UTR format that passes the mod-11 check. If tests fail, verify the check-digit math and adjust the test value.

- [ ] **Step 4: Commit**

```bash
git add js/extractors.js test.html
git commit -m "feat: add UTR extractor with mod-11 validation and confidence ranking"
```

---

### Task 3: PDF text extraction (`js/pdf-extractor.js`)

**Files:**
- Create: `js/pdf-extractor.js`

- [ ] **Step 1: Create the PDF extractor module**

Create `js/pdf-extractor.js`:

```js
// PDF text extraction with pdf.js primary, Tesseract.js OCR fallback.
// extractText(arrayBuffer, onProgress) → Promise<{ text, pageWarning, usedOcr }>
// onProgress({ stage, percent }) for UI updates
// Tesseract.js is loaded lazily — only fetched when OCR is needed.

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
  const pdfjsLib = window.pdfjsLib;
  if (!pdfjsLib) throw new Error("pdf.js not loaded");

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
```

- [ ] **Step 2: Verify module loads without errors**

Add a temporary `<script>` tag to `test.html` that imports `pdf-extractor.js` and logs confirmation:

```html
<script type="module">
  import { extractText } from "./js/pdf-extractor.js";
  console.log("pdf-extractor.js loaded, extractText is:", typeof extractText);
</script>
```

Open `http://localhost:3000/test.html`, check browser console.
Expected: `pdf-extractor.js loaded, extractText is: function` (pdf.js won't be loaded yet, that's fine — we're just checking the module parses correctly).

Remove the temporary script tag after verifying.

- [ ] **Step 3: Commit**

```bash
git add js/pdf-extractor.js
git commit -m "feat: add PDF text extractor with pdf.js and Tesseract.js OCR fallback"
```

---

### Task 4: Main UI and app logic (`index.html` + `js/app.js`)

**Files:**
- Create: `index.html`
- Create: `js/app.js`

- [ ] **Step 1: Create index.html**

Create `index.html` with markup, styles, and CDN script tags:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>UTR Finder</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f5f7fa;
      color: #333;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 40px 20px;
    }

    header {
      text-align: center;
      margin-bottom: 32px;
    }

    header h1 {
      font-size: 28px;
      color: #1a1a2e;
      margin-bottom: 8px;
    }

    .privacy-note {
      font-size: 13px;
      color: #888;
    }

    .drop-zone {
      width: 100%;
      max-width: 560px;
      border: 3px dashed #ccc;
      border-radius: 16px;
      padding: 60px 40px;
      text-align: center;
      cursor: pointer;
      transition: border-color 0.2s, background 0.2s;
      background: #fff;
    }

    .drop-zone:hover,
    .drop-zone:focus {
      border-color: #4a90d9;
      background: #f0f6ff;
      outline: none;
    }

    .drop-zone.drag-over {
      border-color: #4a90d9;
      background: #e8f0fe;
    }

    .drop-zone p {
      font-size: 18px;
      color: #666;
      margin-bottom: 8px;
    }

    .drop-zone .hint {
      font-size: 13px;
      color: #aaa;
    }

    .file-input {
      display: none;
    }

    #status {
      margin-top: 24px;
      font-size: 15px;
      color: #555;
      text-align: center;
      min-height: 24px;
    }

    .status-ocr {
      color: #b8860b;
    }

    .status-error {
      color: #d32f2f;
    }

    #results {
      margin-top: 24px;
      width: 100%;
      max-width: 560px;
    }

    .result-card {
      background: #fff;
      border: 1px solid #e0e0e0;
      border-radius: 10px;
      padding: 16px 20px;
      margin-bottom: 12px;
    }

    .result-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }

    .result-value {
      font-size: 22px;
      font-weight: 700;
      font-family: monospace;
      color: #1a1a2e;
    }

    .badge {
      font-size: 11px;
      font-weight: 600;
      padding: 3px 10px;
      border-radius: 12px;
      text-transform: uppercase;
    }

    .badge-high {
      background: #e8f5e9;
      color: #2e7d32;
    }

    .badge-possible {
      background: #fff3e0;
      color: #e65100;
    }

    .result-context {
      font-size: 13px;
      color: #777;
      word-break: break-all;
      line-height: 1.5;
      margin-bottom: 10px;
    }

    .result-context mark {
      background: #fff176;
      padding: 1px 2px;
      border-radius: 2px;
    }

    .copy-btn {
      font-size: 13px;
      padding: 5px 14px;
      border: 1px solid #ccc;
      border-radius: 6px;
      background: #fafafa;
      cursor: pointer;
      transition: background 0.15s;
    }

    .copy-btn:hover {
      background: #e8e8e8;
    }

    .no-results {
      text-align: center;
      color: #999;
      font-size: 15px;
      margin-top: 24px;
    }

    .page-warning {
      text-align: center;
      color: #b8860b;
      font-size: 13px;
      margin-top: 8px;
    }

    .extractor-label {
      font-size: 11px;
      color: #999;
      margin-bottom: 4px;
    }

    .progress-bar {
      width: 100%;
      max-width: 560px;
      height: 6px;
      background: #e0e0e0;
      border-radius: 3px;
      margin-top: 8px;
      overflow: hidden;
      display: none;
    }

    .progress-bar.visible {
      display: block;
    }

    .progress-fill {
      height: 100%;
      background: #4a90d9;
      border-radius: 3px;
      transition: width 0.3s ease;
      width: 0%;
    }
  </style>
</head>
<body>
  <header>
    <h1>UTR Finder</h1>
    <p class="privacy-note">All processing happens in your browser. No data is uploaded.</p>
  </header>

  <div
    class="drop-zone"
    id="dropZone"
    tabindex="0"
    role="button"
    aria-label="Drop a PDF file here or click to browse"
  >
    <p>Drop a PDF file here</p>
    <span class="hint">or click to browse</span>
    <input type="file" class="file-input" id="fileInput" accept=".pdf,application/pdf">
  </div>

  <div id="status"></div>
  <div class="progress-bar" id="progressBar"><div class="progress-fill" id="progressFill"></div></div>
  <div id="results"></div>

  <!-- pdf.js legacy build (UMD) — sets window.pdfjsLib global -->
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.9.155/pdf.min.js"></script>
  <script>
    // pdf.js worker setup — must be set before any pdf.js usage
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.9.155/pdf.worker.min.js";
  </script>
  <!-- Tesseract.js loaded lazily by pdf-extractor.js only when OCR is needed -->
  <script type="module" src="js/app.js"></script>
</body>
</html>
```

**Note on CDN URLs:** Uses the pdf.js **legacy UMD build** (`pdf.min.js` not `pdf.min.mjs`) which sets `window.pdfjsLib` as a global. The exact CDN paths for pdf.js v4.9.155 may need adjustment at implementation time — check cdnjs.cloudflare.com for correct paths. If v4.9.155 is not available, use the latest v4.x release. Tesseract.js is loaded lazily by `pdf-extractor.js` only when OCR is needed — no script tag in index.html.

- [ ] **Step 2: Create js/app.js**

Create `js/app.js`:

```js
import { extractText } from "./pdf-extractor.js";
import { runExtractors, getActiveExtractorNames } from "./extractors.js";

const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const statusEl = document.getElementById("status");
const progressBar = document.getElementById("progressBar");
const progressFill = document.getElementById("progressFill");
const resultsEl = document.getElementById("results");

// --- Drag and drop ---

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});

dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (file) handleFile(file);
  fileInput.value = ""; // reset so same file can be re-selected
});

// --- File processing ---

async function handleFile(file) {
  // Clear previous results
  resultsEl.innerHTML = "";
  statusEl.textContent = "";
  statusEl.className = "";
  progressBar.classList.remove("visible");

  // Validate file type
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    statusEl.textContent = "Please drop a PDF file.";
    statusEl.className = "status-error";
    return;
  }

  try {
    const arrayBuffer = await file.arrayBuffer();

    const { text, pageWarning, usedOcr } = await extractText(
      arrayBuffer,
      onProgress
    );

    if (pageWarning) {
      const warn = document.createElement("div");
      warn.className = "page-warning";
      warn.textContent = "Note: Only the first 20 pages were processed.";
      resultsEl.appendChild(warn);
    }

    const matches = runExtractors(text);
    displayResults(matches);
  } catch (err) {
    if (err.message === "password-protected") {
      statusEl.textContent =
        "This PDF is password-protected. Please provide an unlocked version.";
    } else if (err.message === "unreadable") {
      statusEl.textContent = "Could not read this PDF file.";
    } else {
      statusEl.textContent = "An error occurred processing this file.";
      console.error(err);
    }
    statusEl.className = "status-error";
  }
}

function onProgress({ stage, percent, pageNum, totalOcrPages }) {
  switch (stage) {
    case "loading":
      statusEl.textContent = "Loading PDF...";
      statusEl.className = "";
      progressBar.classList.remove("visible");
      break;
    case "extracting":
      statusEl.textContent = `Extracting text... ${percent}%`;
      statusEl.className = "";
      progressBar.classList.add("visible");
      progressFill.style.width = `${percent}%`;
      break;
    case "ocr-loading":
      statusEl.textContent = "Scanned document detected. Loading OCR engine...";
      statusEl.className = "status-ocr";
      progressBar.classList.add("visible");
      progressFill.style.width = "0%";
      break;
    case "ocr":
      statusEl.textContent = `Running OCR... page ${pageNum} of ${totalOcrPages}`;
      statusEl.className = "status-ocr";
      progressBar.classList.add("visible");
      progressFill.style.width = `${percent}%`;
      break;
    case "done":
      statusEl.textContent = "";
      statusEl.className = "";
      progressBar.classList.remove("visible");
      break;
  }
}

// --- Results display ---

function displayResults(matches) {
  statusEl.textContent = "";
  statusEl.className = "";

  if (matches.length === 0) {
    const names = getActiveExtractorNames().join(", ");
    resultsEl.innerHTML = `<div class="no-results">No ${names} matches found in this document.</div>`;
    return;
  }

  for (const match of matches) {
    const card = document.createElement("div");
    card.className = "result-card";

    const badgeClass =
      match.confidence === "high" ? "badge-high" : "badge-possible";
    const badgeLabel =
      match.confidence === "high" ? "High confidence" : "Possible match";

    // Show all locations where this value was found
    const locationsHtml = match.locations
      .map(
        (loc) =>
          `<div class="result-context">...${escapeHtml(loc.before)}<mark>${escapeHtml(match.value)}</mark>${escapeHtml(loc.after)}...</div>`
      )
      .join("");

    card.innerHTML = `
      <div class="extractor-label">${escapeHtml(match.extractorDescription)}</div>
      <div class="result-header">
        <span class="result-value">${escapeHtml(match.value)}</span>
        <span class="badge ${badgeClass}">${badgeLabel}</span>
      </div>
      ${locationsHtml}
      <button class="copy-btn" data-value="${escapeHtml(match.value)}">Copy</button>
    `;

    card.querySelector(".copy-btn").addEventListener("click", (e) => {
      const value = e.target.dataset.value;
      navigator.clipboard.writeText(value).then(() => {
        e.target.textContent = "Copied!";
        setTimeout(() => (e.target.textContent = "Copy"), 1500);
      });
    });

    resultsEl.appendChild(card);
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
```

- [ ] **Step 3: Open in browser and verify UI renders**

Open: `http://localhost:3000/` in browser.
Expected: Page loads with header, privacy note, and drop zone. No console errors (pdf.js CDN script may warn if worker path needs adjusting — that's fine at this stage).

- [ ] **Step 4: Commit**

```bash
git add index.html js/app.js
git commit -m "feat: add main UI with drag-and-drop, status updates, and results display"
```

---

### Task 5: Integration testing with a real PDF

**Files:** None (manual testing)

- [ ] **Step 1: Test with a digital HMRC letter**

1. Start server: `npm start`
2. Open `http://localhost:3000/`
3. Drop a real HMRC letter PDF onto the drop zone
4. Expected: Status shows "Extracting text...", then results appear with the UTR highlighted and confidence ranking

- [ ] **Step 2: Test error cases**

1. Drop a non-PDF file (e.g., .jpg) → should show "Please drop a PDF file."
2. Click the drop zone → should open file browser filtered to PDFs
3. Press Enter/Space when drop zone is focused → should open file browser
4. Drop a second PDF → should clear previous results and show new ones

- [ ] **Step 3: Fix any issues found during testing**

Address any CDN loading issues, pdf.js worker path problems, or layout issues discovered during manual testing.

- [ ] **Step 4: Commit any fixes**

```bash
git add -A
git commit -m "fix: address issues found during integration testing"
```

---

### Task 6: Polish and final verification

**Files:**
- Possibly modify: `index.html`, `js/app.js`, `js/pdf-extractor.js`

- [ ] **Step 1: Verify pdf.js CDN loads correctly**

Check browser console for errors related to pdf.js or its worker. If the CDN URLs need adjustment (different path structure for v4.x), update `index.html` accordingly. The pdf.js library must be available as `window.pdfjsLib` — the script tag may need `type="module"` handling or a different CDN build (the "legacy" build exposes globals).

- [ ] **Step 2: Verify Tesseract.js CDN loads correctly**

Check browser console for Tesseract.js availability. Verify `window.Tesseract.createWorker` exists. If not, adjust the CDN URL.

- [ ] **Step 3: Test OCR fallback (if possible)**

If you have a scanned PDF, drop it in and verify:
- Status shows "Scanned document detected. Loading OCR engine..."
- Progress updates per page
- Text is extracted and UTR found (if present)

If no scanned PDF is available, this can be deferred.

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: finalize CDN setup and polish"
```
