import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDouyinSearchUrl, createDouyinVideoTargets } from "../src/domain/douyinCollection.js";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sourceType = args["source-type"] === "keyword" ? "keyword" : "account";
  const keyword = args.keyword ?? "";
  const startUrl = args["profile-url"] || args.url || (sourceType === "keyword" ? buildDouyinSearchUrl(keyword) : "");
  const limit = Number(args.limit ?? 1);
  const scanLimit = Number(args["scan-limit"] ?? limit);
  const port = Number(args.port ?? 9224);
  const out = args.out ?? join(rootDir, "data/imports/latest-douyin-import.json");
  const userDataDir = args["user-data-dir"] ?? join(rootDir, ".collector/chrome-douyin");
  const assumeReady = args["assume-ready"] === "true" || args["assume-ready"] === "1";
  const loginWaitMs = Math.max(0, Number(args["login-wait-ms"] ?? (assumeReady ? 90000 : 0)));

  if (!startUrl) {
    process.stderr.write("Usage: node scripts/collect-douyin.mjs --profile-url <douyin url> [--limit 10]\n");
    process.exit(1);
  }

  await mkdir(userDataDir, { recursive: true });
  await mkdir(dirname(out), { recursive: true });

  const chrome = launchChrome({ port, userDataDir, startUrl });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let page;

  try {
    process.stdout.write("\n已打开独立 Chrome 窗口。\n");
    if (!assumeReady) {
      process.stdout.write("请在这个窗口里登录抖音网页版，完成验证码，然后确认能看到账号主页或搜索结果。\n");
      await rl.question("完成后回到这里按 Enter 开始自动采集...");
    } else {
      process.stdout.write("已启用免确认模式，将直接按当前登录态开始自动采集。\n");
    }

    page = await connectToPage(port, startUrl);
    await page.enable();
    await page.navigate(startUrl);
    const pageInfo = await waitForVideoTargets(page, scanLimit, loginWaitMs);
    const targets = createDouyinVideoTargets(pageInfo.anchors, scanLimit);
    const collected = [];
    const warnings = [];

    if (targets.length === 0) {
      warnings.push("没有在当前页面发现抖音视频链接；如果页面要求登录，请在打开的 Chrome 完成登录后重试。");
    }

    for (const [index, target] of targets.entries()) {
      if (collected.length >= limit) {
        break;
      }

      process.stdout.write(`尝试 ${index + 1}/${targets.length}（已采集 ${collected.length}/${limit}）: ${target.url}\n`);
      const opened = await openVideoFromList(page, target);

      if (!opened.opened) {
        warnings.push(`跳过 ${target.url}: 页面里没有找到可点击视频卡片`);
        continue;
      }

      const video = await waitForReadableVideo(page, target);

      if (!video?.title && !video?.body) {
        warnings.push(`跳过 ${target.url}: 未读到可用标题或文案`);
        await page.navigate(startUrl);
        await page.wait(1600);
        continue;
      }

      collected.push(toSample(video, target));
      await page.navigate(startUrl);
      await page.wait(1600);
    }

    const payload = {
      type: "douyin-auto-import-v1",
      collectedAt: new Date().toISOString(),
      sourceAccount: {
        platform: "douyin",
        sourceType,
        profileUrl: startUrl,
        pageTitle: pageInfo.title
      },
      samples: collected,
      warnings
    };

    await writeFile(out, JSON.stringify(payload, null, 2), "utf8");
    process.stdout.write(`\n采集完成：${collected.length} 条样本\n输出文件：${out}\n`);
  } finally {
    page?.close();
    rl.close();
    chrome.unref();
  }
}

async function waitForVideoTargets(page, scanLimit, loginWaitMs) {
  const startedAt = Date.now();
  let lastInfo = await collectPageInfo(page);
  let lastNoticeAt = 0;

  while (createDouyinVideoTargets(lastInfo.anchors, scanLimit).length === 0 && Date.now() - startedAt < loginWaitMs) {
    const elapsed = Date.now() - startedAt;

    if (elapsed - lastNoticeAt > 10000) {
      process.stdout.write("还没有读到视频列表。如果 Chrome 正在要求登录或验证，请先在窗口里完成。\n");
      lastNoticeAt = elapsed;
    }

    await page.wait(2400);
    lastInfo = await collectPageInfo(page);
  }

  return lastInfo;
}

async function collectPageInfo(page) {
  return page.evaluate(`
    (async () => {
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      window.scrollTo(0, 0);
      await sleep(900);
      for (let i = 0; i < 6; i += 1) {
        window.scrollBy(0, window.innerHeight * 0.9);
        await sleep(900);
      }
      const anchors = Array.from(document.querySelectorAll("a")).map((a) => a.href || a.getAttribute("href") || "");
      return { anchors, text: document.body?.innerText || "", title: document.title || "" };
    })()
  `);
}

async function openVideoFromList(page, target) {
  for (let attempt = 0; attempt < 14; attempt += 1) {
    const clickable = await page.evaluate(buildFindVideoCardExpression(target.videoId, attempt));

    if (clickable?.found) {
      await page.clickAt(clickable.x, clickable.y);
      await page.wait(1800);
      return { opened: true, href: clickable.href };
    }

    await page.wait(650);
  }

  await page.navigate(target.url);
  await page.wait(2200);
  return { opened: true, href: target.url };
}

async function waitForReadableVideo(page, target) {
  for (let attempt = 0; attempt < 18; attempt += 1) {
    const video = await page.evaluate(buildExtractVideoExpression(target));

    if (video?.ready) {
      return video;
    }

    await page.wait(650);
  }

  return null;
}

function buildFindVideoCardExpression(videoId, attempt) {
  return `
    (async () => {
      const videoId = ${JSON.stringify(videoId)};
      const attempt = ${Number(attempt)};
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const isVisible = (element) => {
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 10 && rect.height > 10 && style.display !== "none" && style.visibility !== "hidden";
      };

      if (attempt === 0) {
        window.scrollTo(0, 0);
        await sleep(500);
      } else {
        window.scrollBy(0, window.innerHeight * 0.78);
        await sleep(650);
      }

      const anchor = Array.from(document.querySelectorAll("a")).find((item) =>
        String(item.href || item.getAttribute("href") || "").includes("/video/" + videoId) && isVisible(item)
      );

      if (!anchor) return { found: false };

      const clickable = anchor.closest("article, section, li, [class*='card'], [class*='Card'], [class*='video'], [class*='Video']") || anchor;
      clickable.scrollIntoView({ block: "center", inline: "center" });
      await sleep(250);
      const rect = clickable.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 4, Math.max(4, rect.left + rect.width / 2));
      const y = Math.min(window.innerHeight - 4, Math.max(4, rect.top + rect.height / 2));

      return {
        found: true,
        x,
        y,
        href: anchor.href || anchor.getAttribute("href") || "",
        cardText: (clickable.innerText || anchor.innerText || "").slice(0, 1000)
      };
    })()
  `;
}

function buildExtractVideoExpression(target) {
  return `
    (() => {
      const sourceUrl = ${JSON.stringify(target.url)};
      const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
      const rawText = clean(document.body?.innerText || "");
      const lines = rawText.split(/\\n|\\s{2,}/).map(clean).filter(Boolean);
      const titleFromMeta = clean(document.querySelector("meta[property='og:title']")?.content);
      const descFromMeta = clean(document.querySelector("meta[property='og:description']")?.content);
      const titleFromDom =
        clean(document.querySelector("h1")?.innerText) ||
        clean(document.querySelector("[class*='title'], [class*='Title']")?.innerText);
      const title =
        titleFromDom ||
        titleFromMeta.replace(/[-_ ]*抖音.*/, "") ||
        lines.find((line) => line.length >= 4 && line.length <= 90 && !/(登录|关注|点赞|评论|分享|收藏|打开抖音|首页|推荐)/.test(line)) ||
        "";
      const body =
        descFromMeta ||
        lines
          .filter((line) => line !== title)
          .filter((line) => line.length > 2)
          .filter((line) => !/^(登录|关注|点赞|评论|分享|收藏|打开抖音|首页|推荐|搜索|消息)$/.test(line))
          .slice(0, 16)
          .join("\\n");
      const dateText =
        rawText.match(/(\\d{4}[年./-]\\d{1,2}[月./-]\\d{1,2}|\\d{1,2}[月./-]\\d{1,2}|今天|昨天|\\d+小时前|\\d+天前)/)?.[1] || "";

      return {
        ready: Boolean(title || body),
        sourceUrl,
        url: location.href.includes("/video/") ? location.href : sourceUrl,
        title,
        body: body || rawText.slice(0, 1200),
        dateText,
        metricText: rawText.slice(0, 4000),
        rawText: rawText.slice(0, 7000)
      };
    })()
  `;
}

function toSample(video, target) {
  const url = video.url || video.sourceUrl || target.url;
  return {
    id: `douyin-${target.videoId}`,
    platform: "douyin",
    accountId: "__douyin_auto_collected__",
    title: video.title || "抖音视频样本",
    body: video.body || video.rawText || "",
    publishedAt: normalizeDate(video.dateText),
    source: "douyin-auto-collector",
    metrics: parseMetrics(video.metricText),
    assets: [{ type: "source-url", url }],
    tags: extractTags(`${video.title}\n${video.body}`)
  };
}

function parseMetrics(text) {
  return {
    likes: readMetric(text, ["点赞", "赞"]),
    comments: readMetric(text, ["评论"]),
    saves: readMetric(text, ["收藏"]),
    shares: readMetric(text, ["分享", "转发"]),
    views: readMetric(text, ["播放", "播放量", "浏览", "观看"])
  };
}

function readMetric(text, labels) {
  for (const label of labels) {
    const after = String(text ?? "").match(new RegExp(`${label}\\s*([0-9,.万kK]+)`));
    const before = String(text ?? "").match(new RegExp(`([0-9,.万kK]+)\\s*${label}`));
    const value = after?.[1] ?? before?.[1];
    if (value) return parseCompactNumber(value);
  }
  return 0;
}

function parseCompactNumber(value) {
  const text = String(value ?? "").replace(/,/g, "");
  const multiplier = /万/.test(text) ? 10000 : /[kK]/.test(text) ? 1000 : 1;
  const number = Number.parseFloat(text.replace(/[万kK]/g, ""));
  return Number.isFinite(number) ? Math.round(number * multiplier) : 0;
}

function extractTags(text) {
  const tags = [];
  const matcher = /#([\p{Script=Han}\w-]+)/gu;
  let match;
  while ((match = matcher.exec(text))) {
    if (!tags.includes(match[1])) tags.push(match[1]);
  }
  return tags;
}

function normalizeDate(value) {
  const text = String(value ?? "");
  const now = new Date();

  if (/今天|小时前/.test(text)) {
    return `${formatDate(now)}T12:00:00+08:00`;
  }

  if (/昨天/.test(text)) {
    return `${formatDate(new Date(now.getTime() - 86400000))}T12:00:00+08:00`;
  }

  const daysAgo = text.match(/(\d+)天前/);
  if (daysAgo) {
    return `${formatDate(new Date(now.getTime() - Number(daysAgo[1]) * 86400000))}T12:00:00+08:00`;
  }

  const full = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (full) {
    return `${full[1]}-${pad(full[2])}-${pad(full[3])}T12:00:00+08:00`;
  }

  const short = text.match(/(\d{1,2})[-/.月](\d{1,2})/);
  if (short) {
    return `${now.getFullYear()}-${pad(short[1])}-${pad(short[2])}T12:00:00+08:00`;
  }

  return `${formatDate(now)}T12:00:00+08:00`;
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function launchChrome({ port, userDataDir, startUrl }) {
  return spawn(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    [`--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, "--no-first-run", "--new-window", startUrl],
    { detached: true, stdio: "ignore" }
  );
}

async function connectToPage(port, preferredUrl) {
  await waitForChrome(port);
  const target = (await createDedicatedPageTarget(port, preferredUrl)) ?? (await fetchJson(`http://127.0.0.1:${port}/json/list`))[0];

  if (!target?.webSocketDebuggerUrl) {
    throw new Error("无法连接 Chrome 调试页面");
  }

  return new CdpPage(target.webSocketDebuggerUrl);
}

async function createDedicatedPageTarget(port, preferredUrl) {
  try {
    return await fetchJson(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(preferredUrl)}`, { method: "PUT" });
  } catch {
    return null;
  }
}

async function waitForChrome(port) {
  for (let i = 0; i < 60; i += 1) {
    try {
      await fetchJson(`http://127.0.0.1:${port}/json/version`);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error("Chrome 调试端口启动超时");
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`请求失败 ${response.status}: ${url}`);
  return response.json();
}

class CdpPage {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      const pending = this.pending.get(data.id);
      if (!pending) return;
      this.pending.delete(data.id);
      data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
    });
  }

  async enable() {
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    await this.send("Page.bringToFront");
  }

  async navigate(url) {
    await this.send("Page.navigate", { url });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    return result.result?.value;
  }

  async clickAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }

  wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  close() {
    this.ws.close();
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 调用超时: ${method}`));
        }
      }, 20000);
    });
  }
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith("--")) continue;
    const key = item.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[key] = "true";
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exit(1);
});
