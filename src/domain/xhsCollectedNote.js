export function normalizeCollectedNote({
  platform,
  accountId,
  url,
  title,
  body,
  dateText,
  metricText,
  fallbackYear = new Date().getFullYear()
}) {
  return {
    id: makeSampleId(url),
    platform,
    accountId,
    title: clean(title),
    body: clean(body),
    publishedAt: normalizeDate(dateText, fallbackYear),
    source: "xhs-auto-collector",
    metrics: parseMetrics(metricText),
    assets: url ? [{ type: "source-url", url }] : [],
    tags: extractTags(`${title}\n${body}`)
  };
}

export function isBlockedXhsNotePage({ url, title, body }) {
  const text = clean(`${url}\n${title}\n${body}`);
  const blockedSignals = [
    "/404",
    "你访问的页面不见了",
    "当前笔记暂时无法浏览",
    "请打开小红书App扫码查看",
    "返回首页"
  ];

  return blockedSignals.some((signal) => text.includes(signal));
}

export function parseMetricText(value) {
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

export function pickXhsNoteLinks(hrefs) {
  const seenIds = new Set();
  const links = [];

  for (const href of hrefs) {
    const absolute = normalizeXhsUrl(href);
    const id = noteIdFromUrl(absolute);

    if (!id || seenIds.has(id)) {
      continue;
    }

    seenIds.add(id);
    links.push(absolute);
  }

  return links;
}

export function getXhsNoteId(url) {
  return noteIdFromUrl(url);
}

function parseMetrics(metricText) {
  return {
    likes: readMetric(metricText, ["点赞", "赞"]),
    comments: readMetric(metricText, ["评论"]),
    saves: readMetric(metricText, ["收藏"]),
    shares: readMetric(metricText, ["转发", "分享"]),
    views: readMetric(metricText, ["播放", "播放量", "浏览", "浏览量", "观看", "观看量"])
  };
}

function readMetric(text, labels) {
  for (const label of labels) {
    const afterLabel = String(text ?? "").match(new RegExp(`${label}\\s*([0-9,.万kK]+)`));
    const beforeLabel = String(text ?? "").match(new RegExp(`([0-9,.万kK]+)\\s*${label}`));
    const value = afterLabel?.[1] ?? beforeLabel?.[1];

    if (value) {
      return parseMetricText(value);
    }
  }

  return 0;
}

function extractTags(text) {
  const tags = [];
  const matcher = /#([\p{Script=Han}\w-]+)/gu;
  let match;

  while ((match = matcher.exec(text))) {
    if (!tags.includes(match[1])) {
      tags.push(match[1]);
    }
  }

  return tags;
}

function normalizeDate(value, fallbackYear) {
  const text = clean(value);
  const today = new Date();

  if (/今天/.test(text)) {
    return `${formatDate(today)}T12:00:00+08:00`;
  }

  if (/昨天/.test(text)) {
    const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
    return `${formatDate(yesterday)}T12:00:00+08:00`;
  }

  const full = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  const short = text.match(/(\d{1,2})[-/.月](\d{1,2})/);

  if (full) {
    return `${full[1]}-${pad(full[2])}-${pad(full[3])}T12:00:00+08:00`;
  }

  if (short) {
    return `${fallbackYear}-${pad(short[1])}-${pad(short[2])}T12:00:00+08:00`;
  }

  return `${formatDate(today)}T12:00:00+08:00`;
}

function normalizeXhsUrl(href) {
  const text = String(href ?? "").trim();

  if (text.startsWith("https://www.xiaohongshu.com/")) {
    return text;
  }

  if (text.startsWith("/")) {
    return `https://www.xiaohongshu.com${text}`;
  }

  return text;
}

function noteIdFromUrl(url) {
  return url.match(/\/(?:explore|discovery\/item)\/([^/?#]+)/)?.[1] ?? "";
}

function makeSampleId(url) {
  const noteId = noteIdFromUrl(url);
  return noteId ? `xhs-${noteId}` : `sample-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value) {
  return String(value).padStart(2, "0");
}
