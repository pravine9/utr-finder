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
