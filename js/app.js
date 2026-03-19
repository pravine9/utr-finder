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
  const files = Array.from(e.dataTransfer.files);
  if (files.length > 0) handleFiles(files);
});

dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});

fileInput.addEventListener("change", () => {
  const files = Array.from(fileInput.files);
  if (files.length > 0) handleFiles(files);
  fileInput.value = "";
});

// --- File processing ---

async function handleFiles(files) {
  resultsEl.innerHTML = "";
  statusEl.textContent = "";
  statusEl.className = "";
  progressBar.classList.remove("visible");

  // Filter to PDFs only
  const pdfFiles = files.filter(
    (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
  );
  const skipped = files.length - pdfFiles.length;

  if (pdfFiles.length === 0) {
    statusEl.textContent = "Please drop PDF files.";
    statusEl.className = "status-error";
    return;
  }

  if (skipped > 0) {
    const note = document.createElement("div");
    note.className = "page-warning";
    note.textContent = `${skipped} non-PDF file(s) skipped.`;
    resultsEl.appendChild(note);
  }

  for (let i = 0; i < pdfFiles.length; i++) {
    const file = pdfFiles[i];
    const fileLabel = pdfFiles.length > 1
      ? `[${i + 1}/${pdfFiles.length}] ${file.name}: `
      : "";

    try {
      const arrayBuffer = await file.arrayBuffer();

      const { text, pageWarning, usedOcr } = await extractText(
        arrayBuffer,
        (progress) => onProgress(progress, fileLabel)
      );

      // File heading when processing multiple files
      if (pdfFiles.length > 1) {
        const heading = document.createElement("div");
        heading.className = "file-heading";
        heading.textContent = file.name;
        resultsEl.appendChild(heading);
      }

      if (pageWarning) {
        const warn = document.createElement("div");
        warn.className = "page-warning";
        warn.textContent = "Note: Only the first 20 pages were processed.";
        resultsEl.appendChild(warn);
      }

      const matches = runExtractors(text);
      displayResults(matches);
    } catch (err) {
      const errorMsg = err.message === "password-protected"
        ? `${file.name}: Password-protected. Please provide an unlocked version.`
        : err.message === "unreadable"
        ? `${file.name}: Could not read this PDF file.`
        : `${file.name}: An error occurred processing this file.`;

      const errorEl = document.createElement("div");
      errorEl.className = "file-error";
      errorEl.textContent = errorMsg;
      resultsEl.appendChild(errorEl);

      if (err.message !== "password-protected" && err.message !== "unreadable") {
        console.error(file.name, err);
      }
    }
  }

  statusEl.textContent = "";
  statusEl.className = "";
  progressBar.classList.remove("visible");
}

function onProgress({ stage, percent, pageNum, totalOcrPages }, fileLabel = "") {
  switch (stage) {
    case "loading":
      statusEl.textContent = `${fileLabel}Loading PDF...`;
      statusEl.className = "";
      progressBar.classList.remove("visible");
      break;
    case "extracting":
      statusEl.textContent = `${fileLabel}Extracting text... ${percent}%`;
      statusEl.className = "";
      progressBar.classList.add("visible");
      progressFill.style.width = `${percent}%`;
      break;
    case "ocr-loading":
      statusEl.textContent = `${fileLabel}Scanned document detected. Loading OCR engine...`;
      statusEl.className = "status-ocr";
      progressBar.classList.add("visible");
      progressFill.style.width = "0%";
      break;
    case "ocr":
      statusEl.textContent = `${fileLabel}Running OCR... page ${pageNum} of ${totalOcrPages}`;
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
    const noRes = document.createElement("div");
    noRes.className = "no-results";
    noRes.textContent = `No ${names} matches found in this document.`;
    resultsEl.appendChild(noRes);
    return;
  }

  for (const match of matches) {
    const card = document.createElement("div");
    card.className = "result-card";

    const badgeClass =
      match.confidence === "high" ? "badge-high" : "badge-possible";
    const badgeLabel =
      match.confidence === "high" ? "High confidence" : "Possible match";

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
