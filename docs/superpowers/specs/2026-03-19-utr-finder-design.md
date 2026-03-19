# UTR Finder — Design Spec

## Overview

A client-side web tool that extracts 10-digit Unique Taxpayer References (UTRs) from HMRC letters dropped as PDF files. Zero hosting cost — runs entirely in the browser as static files. No data leaves the browser — all processing is local.

## Architecture

```
utr-finder/
├── index.html           # Entry point, UI markup + styles
├── js/
│   ├── app.js           # Drag-and-drop handling, UI orchestration
│   ├── pdf-extractor.js # PDF → text (pdf.js first, Tesseract.js OCR fallback)
│   └── extractors.js    # Pluggable pattern matchers (UTR first, expandable)
└── package.json         # Local dev server script only
```

No build step. No framework. pdf.js and Tesseract.js loaded via CDN with pinned versions.

## Data Flow

1. User drops a PDF onto the drop zone (or clicks to browse). One file at a time — dropping a new file clears previous results.
2. `app.js` reads the file as an ArrayBuffer
3. `pdf-extractor.js` attempts text extraction via pdf.js on each page
4. For each page: if fewer than 20 non-whitespace characters are extracted, that page falls back to Tesseract.js OCR
5. Extracted text is passed to `extractors.js`
6. Results are displayed in the UI

## PDF Text Extraction (`pdf-extractor.js`)

**Primary: pdf.js (Mozilla)**
- Loads PDF, iterates pages, extracts text content from each page
- Fast and reliable for digitally generated PDFs (most HMRC letters)

**Fallback: Tesseract.js (OCR)**
- Triggers per-page when pdf.js returns fewer than 20 non-whitespace characters for that page
- Renders the page to a canvas at 2x scale (~300 DPI equivalent) for reliable OCR
- Shows progress bar during processing (~2-5 seconds per page)
- Loaded lazily — only fetched from CDN when needed

**Limits:**
- Maximum 20 pages per PDF. Files exceeding this show a warning.

## Extractor Design (`extractors.js`)

Pluggable array of extractor objects. Each extractor defines:

```js
{
  name: "UTR",
  description: "Unique Taxpayer Reference",
  pattern: /\b\d{10}\b/g,
  contextKeywords: ["utr", "unique taxpayer reference", "tax reference"],
  validate: (match) => boolean  // returns true if match passes validation
}
```

**UTR validation:** The `validate` function implements the HMRC modulus 11 check-digit algorithm (weights: 6, 7, 8, 9, 10, 5, 4, 3, 2) to filter out numbers that are not valid UTRs. This dramatically reduces false positives.

**Confidence ranking:**
- **High confidence**: Valid UTR that appears within 100 characters (before or after) of a context keyword
- **Possible match**: Valid UTR without nearby keywords

Results are deduplicated by value — each unique number shown once, with all locations listed. Sorted by confidence, high first.

To add future extractors (e.g., National Insurance number, tax code), add another object to the array. The "no results" message adapts based on which extractors are active.

## UI Design

Single-page layout:

1. **Header** — App title + privacy note ("All processing happens in your browser. No data is uploaded.")
2. **Drop zone** — Large, centred area. Accepts drag-and-drop or click-to-browse. PDF files only. Also accessible via keyboard (focusable, activates on Enter/Space).
3. **Status area** — Shows current state:
   - "Extracting text..." (pdf.js)
   - "Scanned document detected. Running OCR... X%" (Tesseract.js)
4. **Results area** — For each match:
   - The matched value (e.g., `1234567890`) with a copy button
   - Confidence label (High / Possible)
   - Surrounding text context (~50 chars either side) so the user can verify
5. **No results state** — "No matches found in this document"

## Error Handling

- Non-PDF file dropped → "Please drop a PDF file"
- Corrupt/unreadable PDF → "Could not read this PDF file"
- Password-protected PDF → "This PDF is password-protected. Please provide an unlocked version."
- No matches found → "No matches found in this document"
- OCR fallback triggered → Informational message, not an error

## Local Development

`package.json` includes a start script:
```json
{
  "scripts": {
    "start": "npx serve ."
  }
}
```

Run with `npm start` to launch a local server.

## Future Expansion

- Add new extractors to `extractors.js` (NI number, tax codes, addresses, etc.)
- `pdf-extractor.js` is reusable as a standalone module for other projects
- The extractor pattern is portable — can be lifted into any JS project
