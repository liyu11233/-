const fieldMatchers = {
  title: /^标题[:：]\s*(.+)$/m,
  body: /^(?:正文|口播|内容)[:：]\s*([\s\S]*?)(?=\n(?:日期|点赞|评论|收藏|转发|标签)[:：]|$)/m,
  date: /^(?:日期|发布时间)[:：]\s*(.+)$/m,
  likes: /^点赞[:：]\s*(.+)$/m,
  comments: /^评论[:：]\s*(.+)$/m,
  saves: /^收藏[:：]\s*(.+)$/m,
  shares: /^转发[:：]\s*(.+)$/m,
  tags: /^标签[:：]\s*(.+)$/m
};

export function parseXiaohongshuClipboard({ rawText, accountId, platform, fallbackYear = new Date().getFullYear() }) {
  const blocks = splitBlocks(rawText);
  const samples = [];
  const warnings = [];

  blocks.forEach((block, index) => {
    const parsed = parseBlock(block, {
      accountId,
      platform,
      fallbackYear
    });

    if (parsed.sample) {
      samples.push(parsed.sample);
    }

    for (const warning of parsed.warnings) {
      warnings.push({
        severity: warning.includes("已跳过") ? 0 : 1,
        message: `第 ${index + 1} 段${warning}`
      });
    }
  });

  return {
    samples,
    warnings: warnings.sort((a, b) => a.severity - b.severity).map((warning) => warning.message)
  };
}

function splitBlocks(rawText) {
  return String(rawText ?? "")
    .replace(/\r\n/g, "\n")
    .split(/\n\s*(?:---+|={3,}|标题[:：])\s*/g)
    .map((block, index) => (index > 0 && !block.startsWith("标题：") ? `标题：${block}` : block))
    .map((block) => block.trim())
    .filter(Boolean);
}

function parseBlock(block, context) {
  const labeled = readLabeled(block);
  const compact = Object.keys(labeled).length > 0 ? {} : readCompact(block);
  const fields = { ...compact, ...labeled };
  const warnings = [];

  if (!fields.title) {
    warnings.push("缺少标题，已跳过");
  }

  if (!fields.body) {
    warnings.push(isShareLinkOnly(block) ? "检测到分享链接，但缺少笔记正文；需要打开笔记详情页复制正文，已跳过" : "缺少正文，已跳过");
  }

  if (!fields.title || !fields.body) {
    return { sample: null, warnings };
  }

  const publishedAt = normalizeDate(fields.date, context.fallbackYear);

  if (!fields.date) {
    warnings.push("缺少日期，已使用今天日期");
  }

  return {
    sample: {
      id: makeId("sample"),
      platform: context.platform,
      accountId: context.accountId,
      title: fields.title,
      body: fields.body,
      publishedAt,
      source: "assisted-import",
      metrics: {
        likes: parseMetric(fields.likes),
        comments: parseMetric(fields.comments),
        saves: parseMetric(fields.saves),
        shares: parseMetric(fields.shares)
      },
      assets: [],
      tags: parseTags(fields.tags)
    },
    warnings
  };
}

function isShareLinkOnly(block) {
  return /xiaohongshu\.com\/(?:discovery\/item|explore|search_result)/.test(block);
}

function readLabeled(block) {
  const fields = {};

  for (const [key, matcher] of Object.entries(fieldMatchers)) {
    const match = block.match(matcher);

    if (match?.[1]) {
      fields[key] = match[1].trim();
    }
  }

  return fields;
}

function readCompact(block) {
  const lines = block
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {};
  }

  const metricLine = lines.find((line) => /(点赞|评论|收藏|转发)\s*[0-9]/.test(line)) ?? "";
  const tagLine = lines.find((line) => /#/.test(line)) ?? "";
  const dateLine = lines.find((line) => /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}\b/.test(line)) ?? "";
  const bodyLines = lines.filter((line) => line !== lines[0] && line !== metricLine && line !== tagLine && line !== dateLine);

  return {
    title: lines[0],
    body: bodyLines.join("\n"),
    date: dateLine,
    likes: readInlineMetric(metricLine, "点赞"),
    comments: readInlineMetric(metricLine, "评论"),
    saves: readInlineMetric(metricLine, "收藏"),
    shares: readInlineMetric(metricLine, "转发"),
    tags: tagLine
  };
}

function readInlineMetric(line, label) {
  const match = line.match(new RegExp(`${label}\\s*([0-9,.万kK]+)`));
  return match?.[1] ?? "";
}

function normalizeDate(value, fallbackYear) {
  const text = String(value ?? "").trim();
  const now = new Date();

  if (!text) {
    return `${formatDate(now)}T12:00:00+08:00`;
  }

  const normalized = text.replace(/[/.]/g, "-");
  const fullDate = normalized.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  const shortDate = normalized.match(/^(\d{1,2})-(\d{1,2})$/);

  if (fullDate) {
    return `${fullDate[1]}-${pad(fullDate[2])}-${pad(fullDate[3])}T12:00:00+08:00`;
  }

  if (shortDate) {
    return `${fallbackYear}-${pad(shortDate[1])}-${pad(shortDate[2])}T12:00:00+08:00`;
  }

  return `${formatDate(now)}T12:00:00+08:00`;
}

function parseMetric(value) {
  const text = String(value ?? "")
    .replace(/,/g, "")
    .trim();

  if (!text) {
    return 0;
  }

  const multiplier = /万/.test(text) ? 10000 : /[kK]/.test(text) ? 1000 : 1;
  const number = Number.parseFloat(text.replace(/[万kK]/g, ""));

  return Number.isFinite(number) ? Math.round(number * multiplier) : 0;
}

function parseTags(value) {
  return String(value ?? "")
    .replaceAll("#", ",")
    .split(/[,，、\s]+/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
