// Pluggable extractor definitions.
// Each extractor: { name, description, pattern, contextKeywords, validate }
// validate(match) → boolean
// runExtractors(text) → array of { value, confidence, locations, extractorName }

const CONTEXT_WINDOW = 20; // chars before/after match to search for keywords
const CONTEXT_DISPLAY = 50; // chars before/after match to show user

const extractors = [
  {
    name: "UTR",
    description: "Unique Taxpayer Reference",
    // Matches 10 consecutive digits OR 5 digits + space + 5 digits (HMRC format)
    pattern: /\b\d{5}\s\d{5}\b|\b\d{10}\b/g,
    contextKeywords: ["utr", "unique taxpayer reference", "tax reference"],
    validate(match) {
      // HMRC modulus 11 check-digit algorithm
      // Weights: 6, 7, 8, 9, 10, 5, 4, 3, 2 applied to digits 2-10
      // Check digit is digit 1
      const digits = match.replace(/\s/g, "").split("").map(Number);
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
      const rawValue = match[0];
      if (!extractor.validate(rawValue)) continue;
      // Normalize: strip spaces so "12345 67890" becomes "1234567890"
      const value = rawValue.replace(/\s/g, "");

      const confidence = getConfidence(
        text,
        match.index,
        rawValue.length,
        extractor.contextKeywords
      );
      const context = getContext(text, match.index, rawValue.length);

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
