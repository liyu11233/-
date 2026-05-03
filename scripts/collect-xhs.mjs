import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createXhsProfileModalTargets,
  isReadableXhsModalSnapshot,
  selectXhsChromePageTarget
} from "../src/domain/xhsCollectionPlan.js";
import {
  isBlockedXhsNotePage,
  normalizeCollectedNote,
} from "../src/domain/xhsCollectedNote.js";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const profileUrl = args["profile-url"];
  const limit = Number(args.limit ?? 1);
  const scanLimit = Number(args["scan-limit"] ?? limit);
  const port = Number(args.port ?? 9223);
  const out = args.out ?? join(rootDir, "data/imports/latest-xhs-import.json");
  const userDataDir = args["user-data-dir"] ?? join(rootDir, ".collector/chrome-xhs");
  const assumeReady = args["assume-ready"] === "true" || args["assume-ready"] === "1";

  if (!profileUrl) {
    process.stderr.write("Usage: npm run collect:xhs -- --profile-url <xiaohongshu profile url> [--limit 10]\n");
    process.exit(1);
  }

  await mkdir(userDataDir, { recursive: true });
  await mkdir(dirname(out), { recursive: true });

  const chrome = launchChrome({
    port,
    userDataDir,
    startUrl: profileUrl
  });

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout
  });

  let page;

  try {
    process.stdout.write("\n已打开独立 Chrome 窗口。\n");
    if (!assumeReady) {
      process.stdout.write("请在这个窗口里登录小红书，完成验证码，然后确认能看到对标账号主页。\n");
      process.stdout.write("如果手动点击一篇笔记能在当前页弹出卡片，就可以回到这里继续。\n");
      await rl.question("完成后回到这里按 Enter 开始自动采集...");
    } else {
      process.stdout.write("已启用免确认模式，将直接按当前登录态开始自动采集。\n");
    }

    page = await connectToPage(port, profileUrl);
    await page.enable();
    await page.navigate(profileUrl);
    await page.wait(2500);

    const profileInfo = await page.evaluate(`
      (async () => {
        window.scrollTo(0, 0);
        await new Promise((resolve) => setTimeout(resolve, 800));
        for (let i = 0; i < 5; i += 1) {
          window.scrollBy(0, window.innerHeight * 0.9);
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
        const anchors = Array.from(document.querySelectorAll("a")).map((a) => a.href || a.getAttribute("href") || "");
        const text = document.body?.innerText || "";
        const title = document.title || "";
        return { anchors, text, title };
      })()
    `);

    const targets = createXhsProfileModalTargets(profileInfo.anchors, scanLimit);
    const collected = [];
    const warnings = [];

    for (const [index, target] of targets.entries()) {
      if (collected.length >= limit) {
        break;
      }

      process.stdout.write(`尝试 ${index + 1}/${targets.length}（已采集 ${collected.length}/${limit}）: ${target.url}\n`);
      const opened = await openNoteModalFromProfile(page, target);

      if (!opened.opened) {
        warnings.push(`跳过 ${target.url}: 在账号主页没有找到可点击卡片`);
        continue;
      }

      try {
        const note = await waitForReadableNoteModal(page, target);

        if (!note) {
          warnings.push(`跳过 ${target.url}: 已点击卡片，但没有读到弹窗内容`);
          continue;
        }

        if (isBlockedXhsNotePage({ url: note.url, title: note.title, body: note.body || note.rawText })) {
          warnings.push(`跳过 ${target.url}: 点击卡片后仍进入不可浏览页`);
          continue;
        }

        const sample = normalizeCollectedNote({
          platform: "xiaohongshu",
          accountId: "__xhs_auto_collected__",
          url: note.sourceUrl || target.url,
          title: note.title,
          body: note.body,
          dateText: note.dateText,
          metricText: note.metricText,
          fallbackYear: new Date().getFullYear()
        });

        if (!sample.title || !sample.body) {
          warnings.push(`跳过 ${target.url}: 未采集到标题或正文`);
          continue;
        }

        collected.push({
          ...sample,
          rawText: note.rawText
        });
      } finally {
        await closeNoteModal(page, profileUrl);
      }
    }

    const payload = {
      type: "xhs-auto-import-v1",
      collectedAt: new Date().toISOString(),
      sourceAccount: {
        platform: "xiaohongshu",
        profileUrl,
        pageTitle: profileInfo.title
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

async function openNoteModalFromProfile(page, target) {
  for (let attempt = 0; attempt < 14; attempt += 1) {
    const clickable = await page.evaluate(buildFindNoteCardExpression(target.noteId, attempt));

    if (clickable?.found) {
      await page.clickAt(clickable.x, clickable.y);
      await page.wait(1200);
      return {
        opened: true,
        cardText: clickable.cardText,
        href: clickable.href
      };
    }

    await page.wait(650);
  }

  return { opened: false };
}

async function waitForReadableNoteModal(page, target) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const note = await page.evaluate(buildExtractNoteModalExpression(target));

    if (note?.blocked || isReadableXhsModalSnapshot(note)) {
      return note;
    }

    await page.wait(500);
  }

  return null;
}

async function closeNoteModal(page, profileUrl) {
  await page.clickBlankLayer();
  await page.wait(600);

  const stillOpen = await page.evaluate(buildHasVisibleModalExpression());

  if (stillOpen) {
    await page.clickBlankLayer();
    await page.wait(700);
  }

  const currentUrl = await page.evaluate("location.href");

  if (!String(currentUrl).includes("/user/profile/")) {
    await page.navigate(profileUrl);
    await page.wait(1800);
  }
}

function buildFindNoteCardExpression(noteId, attempt) {
  return `
    (async () => {
      const noteId = ${JSON.stringify(noteId)};
      const attempt = ${Number(attempt)};
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const matchesNote = (href) => {
        const value = String(href || "");
        return value.includes("/explore/" + noteId) || value.includes("/discovery/item/" + noteId);
      };
      const isVisible = (element) => {
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 6 && rect.height > 6 && style.display !== "none" && style.visibility !== "hidden";
      };
      const readTarget = () => {
        const anchors = Array.from(document.querySelectorAll("a")).filter((anchor) =>
          matchesNote(anchor.href || anchor.getAttribute("href"))
        );
        const anchor = anchors.find(isVisible) || anchors[0];

        if (!anchor) {
          return null;
        }

        const clickable =
          anchor.closest("article, section, li, [class*='note'], [class*='card'], [class*='cover'], [class*='feed']") ||
          anchor;
        clickable.scrollIntoView({ block: "center", inline: "center" });
        return { anchor, clickable };
      };

      if (attempt === 0) {
        window.scrollTo(0, 0);
        await sleep(500);
      } else {
        window.scrollBy(0, window.innerHeight * 0.8);
        await sleep(650);
      }

      const target = readTarget();

      if (!target) {
        return { found: false };
      }

      await sleep(250);

      const rect = target.clickable.getBoundingClientRect();
      const anchorRect = target.anchor.getBoundingClientRect();
      const activeRect = rect.width * rect.height > 120 ? rect : anchorRect;
      const x = Math.min(window.innerWidth - 4, Math.max(4, activeRect.left + activeRect.width / 2));
      const y = Math.min(window.innerHeight - 4, Math.max(4, activeRect.top + activeRect.height / 2));

      return {
        found: true,
        x,
        y,
        href: target.anchor.href || target.anchor.getAttribute("href") || "",
        cardText: (target.clickable.innerText || target.anchor.innerText || "").slice(0, 1200)
      };
    })()
  `;
}

function buildExtractNoteModalExpression(target) {
  return `
    (() => {
      const targetUrl = ${JSON.stringify(target.url)};
      const noteId = ${JSON.stringify(target.noteId)};
      const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
      const isVisible = (element) => {
        if (!element) return false;
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 20 && rect.height > 20 && style.display !== "none" && style.visibility !== "hidden";
      };
      const detailRoot =
        Array.from(document.querySelectorAll(".note-detail-mask, [class*='note-detail'], [class*='NoteDetail']"))
          .find((element) => isVisible(element) && clean(element.innerText).length > 80) ||
        Array.from(document.querySelectorAll("[role='dialog'], [class*='modal'], [class*='Modal']"))
          .find((element) => isVisible(element) && clean(element.innerText).length > 80);
      const container = detailRoot?.querySelector(".note-container") || detailRoot;
      const interaction = container?.querySelector(".interaction-container") || container;
      const noteContent = interaction?.querySelector(".note-content") || interaction;
      const rawText = clean(container?.innerText || "");
      const blockedText = clean(location.href + " " + document.title + " " + rawText);
      const blocked =
        location.href.includes("/404") ||
        blockedText.includes("你访问的页面不见了") ||
        blockedText.includes("当前笔记暂时无法浏览") ||
        blockedText.includes("请打开小红书App扫码查看");

      if (blocked) {
        return {
          blocked: true,
          ready: false,
          sourceUrl: targetUrl,
          url: location.href,
          title: document.title || "",
          body: rawText,
          dateText: "",
          metricText: rawText,
          rawText: rawText.slice(0, 6000),
          hasDetailContainer: Boolean(detailRoot)
        };
      }

      if (!detailRoot || !container) {
        return {
          ready: false,
          blocked: false,
          sourceUrl: targetUrl,
          url: location.href,
          hasDetailContainer: false
        };
      }

      const lines = String(noteContent?.innerText || rawText)
        .split(/\\n/)
        .map((line) => clean(line))
        .filter(Boolean);
      const title =
        clean(noteContent?.querySelector("#detail-title")?.innerText) ||
        clean(noteContent?.querySelector(".title, [class*='title'], [class*='Title']")?.innerText) ||
        clean(container.querySelector("h1")?.innerText) ||
        lines.find((line) => line.length >= 4 && line.length <= 80 && !/(点赞|评论|收藏|转发|分享|关注|发布|通知)/.test(line)) ||
        "";
      const description =
        clean(noteContent?.querySelector("#detail-desc")?.innerText) ||
        clean(noteContent?.querySelector(".desc, [class*='desc'], [class*='Desc']")?.innerText) ||
        lines
          .filter((line) => line !== title)
          .filter((line) => !/^(点赞|评论|收藏|转发|分享|关注|发布|通知|我|更多|共 \\d+ 条评论|- THE END -)$/.test(line))
          .filter((line) => !/^编辑于/.test(line))
          .join("\\n");
      const dateText =
        clean(noteContent?.querySelector(".bottom-container .date, .date")?.innerText).replace(/^编辑于\\s*/, "") ||
        rawText.match(/编辑于\\s*(\\d{4}[年./-]\\d{1,2}[月./-]\\d{1,2}|\\d{1,2}[月./-]\\d{1,2}|今天|昨天)/)?.[1] ||
        rawText.match(/(\\d{4}[年./-]\\d{1,2}[月./-]\\d{1,2}|\\d{1,2}[月./-]\\d{1,2}|今天|昨天)/)?.[1] ||
        "";
      const engageRoot =
        container.querySelector(".engage-bar .interact-container") ||
        container.querySelector(".interact-container");
      const likes = clean(engageRoot?.querySelector(".like-wrapper .count")?.innerText);
      const saves = clean(engageRoot?.querySelector(".collect-wrapper .count")?.innerText);
      const comments =
        clean(engageRoot?.querySelector(".chat-wrapper .count")?.innerText) ||
        clean(container.querySelector(".comments-el .total")?.innerText).match(/共\\s*([0-9,.万kK]+)\\s*条评论/)?.[1] ||
        "";
      const shares = clean(engageRoot?.querySelector(".share-wrapper .count")?.innerText);
      const metricText = [
        likes && "点赞 " + likes,
        saves && "收藏 " + saves,
        comments && "评论 " + comments,
        shares && "转发 " + shares
      ].filter(Boolean).join(" ");

      return {
        blocked: false,
        ready: Boolean(title && description),
        hasDetailContainer: true,
        sourceUrl: targetUrl,
        url: location.href.includes(noteId) ? location.href : targetUrl,
        title,
        body: description || rawText,
        dateText,
        metricText,
        rawText: rawText.slice(0, 6000)
      };
    })()
  `;
}

function buildHasVisibleModalExpression() {
  return `
    (() => {
      const clean = (value) => String(value || "").replace(/\\s+/g, " ").trim();
      const selectors = "[role='dialog'], [class*='note-detail'], [class*='NoteDetail'], [class*='modal'], [class*='Modal'], [class*='mask'], [class*='Mask'], [class*='overlay'], [class*='Overlay']";
      return Array.from(document.querySelectorAll(selectors)).some((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        return rect.width > 20 && rect.height > 20 && style.display !== "none" && style.visibility !== "hidden" && clean(element.innerText).length > 20;
      });
    })()
  `;
}

function buildClickModalCloseExpression() {
  return `
    (() => {
      const closeCandidates = Array.from(document.querySelectorAll("button, [role='button'], [aria-label], [class*='close'], [class*='Close']"));
      const closeButton = closeCandidates.find((element) => {
        const label = String(element.getAttribute("aria-label") || element.innerText || element.className || "");
        return /关闭|close|Close|取消|返回|×|x/.test(label);
      });

      if (closeButton) {
        closeButton.click();
        return true;
      }

      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
      return false;
    })()
  `;
}

function launchChrome({ port, userDataDir, startUrl }) {
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return spawn(
    chromePath,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--new-window",
      startUrl
    ],
    {
      detached: true,
      stdio: "ignore"
    }
  );
}

async function connectToPage(port, preferredUrl) {
  await waitForChrome(port);
  const target =
    (await createDedicatedPageTarget(port, preferredUrl)) ??
    selectXhsChromePageTarget(await fetchJson(`http://127.0.0.1:${port}/json/list`), preferredUrl);

  if (!target?.webSocketDebuggerUrl) {
    throw new Error("无法连接 Chrome 调试页面");
  }

  return new CdpPage(target.webSocketDebuggerUrl, target.id);
}

async function createDedicatedPageTarget(port, preferredUrl) {
  const encodedUrl = encodeURIComponent(preferredUrl);
  try {
    return await fetchJson(`http://127.0.0.1:${port}/json/new?${encodedUrl}`, {
      method: "PUT"
    });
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
  if (!response.ok) {
    throw new Error(`请求失败 ${response.status}: ${url}`);
  }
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
      if (!pending) {
        return;
      }
      this.pending.delete(data.id);
      if (data.error) {
        pending.reject(new Error(data.error.message));
      } else {
        pending.resolve(data.result);
      }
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
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    return result.result?.value;
  }

  async wait(ms) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  async clickAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }

  async clickBlankLayer() {
    const point = await this.evaluate(`
      (() => {
        const candidates = [
          ".note-detail-mask",
          "[class*='note-detail']",
          "[class*='modal']",
          "[class*='Modal']",
          "[class*='mask']",
          "[class*='Mask']"
        ];
        const element = candidates
          .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
          .find((item) => {
            const rect = item.getBoundingClientRect();
            const style = window.getComputedStyle(item);
            return rect.width > 100 && rect.height > 100 && style.display !== "none" && style.visibility !== "hidden";
          });
        const rect = element?.getBoundingClientRect();
        return {
          x: Math.max(12, Math.min(window.innerWidth - 12, rect ? rect.left + 24 : window.innerWidth / 2)),
          y: Math.max(12, Math.min(window.innerHeight - 12, rect ? rect.bottom - 24 : window.innerHeight - 24))
        };
      })()
    `);

    await this.clickAt(point?.x ?? 24, point?.y ?? 24);
  }

  async pressKey(key) {
    const windowsVirtualKeyCode = key === "Escape" ? 27 : 0;
    await this.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code: key,
      windowsVirtualKeyCode
    });
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode
    });
  }

  close() {
    this.ws.close();
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId;
    this.nextId += 1;
    const message = JSON.stringify({ id, method, params });

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(message);
    });
  }
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      parsed[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return parsed;
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
});
