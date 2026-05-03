export function createTextSyncVideoSpec({ script, title = "全文同步文字视频", preset = "impact-dark", pace = "medium", seed = 1 } = {}) {
  const cleanScript = normalizeScript(script);

  if (!cleanScript) {
    throw new Error("口播稿不能为空");
  }

  const segments = segmentScript(cleanScript).map((text, index) => buildSegment(text, index, seed, pace));
  const joined = normalizeForVerification(segments.map((segment) => segment.text).join(""));
  const source = normalizeForVerification(cleanScript);

  if (joined !== source) {
    throw new Error("全文同步校验失败：屏幕文字与口播稿不一致");
  }

  const totalDurationMs = segments.reduce((total, segment) => total + segment.durationMs, 0);

  return {
    kind: "text-sync-video-v1",
    title,
    preset,
    pace,
    width: 1080,
    height: 1920,
    fps: 30,
    totalDurationMs,
    verification: {
      sourceText: cleanScript,
      screenText: segments.map((segment) => segment.text).join(""),
      normalizedEqual: true
    },
    segments
  };
}

export function normalizeForVerification(value) {
  return String(value ?? "").replace(/\s+/g, "");
}

export function normalizeScript(value) {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function segmentScript(script) {
  const rawParts = script
    .split(/(?<=[。！？!?；;])|\n+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const parts = rawParts.length ? rawParts : [script];
  const segments = [];

  for (const part of parts) {
    for (const chunk of chunkLongText(part, 32)) {
      segments.push(chunk);
    }
  }

  return segments;
}

function chunkLongText(text, maxUnits) {
  if (visualLength(text) <= maxUnits) {
    return [text];
  }

  const chunks = [];
  let current = "";

  for (const char of [...text]) {
    if (current && visualLength(current + char) > maxUnits) {
      if (isLeadingPunctuation(char)) {
        chunks.push(current + char);
        current = "";
      } else {
        chunks.push(current);
        current = char;
      }
    } else {
      current += char;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function isLeadingPunctuation(char) {
  return /[，。！？!?；;、：:,.]/u.test(char);
}

function buildSegment(text, index, seed, pace) {
  const durationMs = estimateDurationMs(text, pace);
  const emphasis = pickEmphasis(text, index, seed);
  const layout = pickLayout(text, index, seed);

  return {
    id: `segment-${index + 1}`,
    index: index + 1,
    text,
    lines: splitLines(text, layout === "vertical" ? 7 : 10),
    emphasis,
    layout,
    animation: pickAnimation(index, seed),
    startMs: 0,
    durationMs
  };
}

function estimateDurationMs(text, pace) {
  const units = visualLength(text);
  const unitMs = pace === "fast" ? 145 : pace === "slow" ? 235 : 185;
  return Math.max(1800, Math.min(6400, Math.round(units * unitMs + 800)));
}

function splitLines(text, maxUnits) {
  return chunkLongText(text, maxUnits);
}

function pickEmphasis(text, index, seed) {
  const chars = [...text].filter((char) => !/[，。！？!?；;、\s]/u.test(char));

  if (chars.length < 4) {
    return "";
  }

  const start = seededIndex(index + seed, Math.max(1, chars.length - 2));
  return chars.slice(start, Math.min(chars.length, start + 2)).join("");
}

function pickLayout(text, index, seed) {
  if (visualLength(text) > 18) {
    return "stacked";
  }

  return seededIndex(index + seed, 5) === 0 ? "vertical" : "stacked";
}

function pickAnimation(index, seed) {
  return ["punch-in", "slide-up", "hard-cut", "tilt-in"][seededIndex(index + seed, 4)];
}

function seededIndex(value, modulo) {
  const x = Math.sin(value * 999) * 10000;
  return Math.abs(Math.floor(x)) % modulo;
}

function visualLength(value) {
  return [...String(value ?? "")].reduce((total, char) => total + (/[\u4e00-\u9fff]/u.test(char) ? 1 : 0.55), 0);
}
