export function parseStructuredModelOutput(text) {
  const raw = String(text ?? "").trim();

  if (!raw) {
    return null;
  }

  const candidates = [
    raw,
    raw.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim(),
    extractBetween(raw, "{", "}"),
    extractBetween(raw, "[", "]")
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      return Array.isArray(parsed) ? { items: parsed } : parsed;
    } catch {
      // Keep trying less strict candidates.
    }
  }

  return null;
}

export function listFromValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }

  return String(value ?? "")
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function stringFromValue(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function extractBetween(raw, startChar, endChar) {
  const start = raw.indexOf(startChar);
  const end = raw.lastIndexOf(endChar);

  if (start === -1 || end === -1 || end <= start) {
    return "";
  }

  return raw.slice(start, end + 1);
}
