export function buildDouyinSearchUrl(keyword) {
  const text = String(keyword ?? "").trim();

  if (!text) {
    throw new Error("抖音关键词不能为空");
  }

  return `https://www.douyin.com/search/${encodeURIComponent(text)}?type=video`;
}

export function isDouyinPlatform(platform) {
  return platform === "douyin";
}

export function createDouyinVideoTargets(hrefs, limit = 20) {
  const seen = new Set();
  const targets = [];

  for (const href of hrefs) {
    const url = normalizeDouyinUrl(href);
    const videoId = getDouyinVideoId(url);

    if (!videoId || seen.has(videoId)) {
      continue;
    }

    seen.add(videoId);
    targets.push({
      videoId,
      url
    });

    if (targets.length >= limit) {
      break;
    }
  }

  return targets;
}

export function getDouyinVideoId(url) {
  return String(url ?? "").match(/\/video\/([^/?#]+)/)?.[1] ?? "";
}

function normalizeDouyinUrl(href) {
  const text = String(href ?? "").trim();

  if (text.startsWith("https://www.douyin.com/")) {
    return text;
  }

  if (text.startsWith("/")) {
    return `https://www.douyin.com${text}`;
  }

  return text;
}
