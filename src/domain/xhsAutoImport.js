import { isBlockedXhsNotePage } from "./xhsCollectedNote.js";

export function normalizeXhsAutoImportSamples(payload, account, options = {}) {
  if (!Array.isArray(payload.samples)) {
    throw new Error("采集 JSON 缺少 samples 数组");
  }

  const makeId = options.makeId ?? defaultMakeId;
  const samples = [];
  const warnings = [];

  payload.samples.forEach((sample, index) => {
    if (!sample.title || !sample.body) {
      warnings.push(`第 ${index + 1} 条缺少标题或正文，已跳过`);
      return;
    }

    if (
      isBlockedXhsNotePage({
        url: readSourceUrls(sample).join("\n"),
        title: sample.title,
        body: sample.body || sample.rawText
      })
    ) {
      warnings.push(`第 ${index + 1} 条是小红书不可浏览页，已跳过`);
      return;
    }

    samples.push({
      ...sample,
      id: sample.id || makeId("sample"),
      platform: account.platform,
      accountId: account.id,
      source: sample.source || "xhs-auto-collector",
      metrics: {
        likes: Number(sample.metrics?.likes) || 0,
        comments: Number(sample.metrics?.comments) || 0,
        saves: Number(sample.metrics?.saves) || 0,
        shares: Number(sample.metrics?.shares) || 0,
        views: Number(sample.metrics?.views) || Number(sample.metrics?.playCount) || Number(sample.metrics?.plays) || 0
      },
      assets: Array.isArray(sample.assets) ? sample.assets : [],
      tags: Array.isArray(sample.tags) ? sample.tags : []
    });
  });

  return { samples, warnings };
}

function readSourceUrls(sample) {
  return Array.isArray(sample.assets) ? sample.assets.map((asset) => asset?.url).filter(Boolean) : [];
}

function defaultMakeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
