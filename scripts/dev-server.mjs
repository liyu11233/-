import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import ffmpegStatic from "ffmpeg-static";
import { createImageGateway } from "../src/server/imageGateway.js";
import { createModelGateway } from "../src/server/modelGateway.js";
import { createSpeechGateway } from "../src/server/speechGateway.js";

const root = process.cwd();
const port = Number(process.env.PORT || 5173);
const gateway = createModelGateway();
const imageGateway = createImageGateway();
const speechGateway = createSpeechGateway();
const generatedImagesDir = join(root, "data/generated-images");
const generatedAudioDir = join(root, "data/generated-audio");
const generatedVideosDir = join(root, "data/generated-videos");

const mimeTypes = {
  ".html": "text/html;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".json": "application/json;charset=utf-8",
  ".svg": "image/svg+xml;charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".m4a": "audio/mp4",
  ".aiff": "audio/aiff"
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

    if (url.pathname === "/api/model/status" && request.method === "GET") {
      sendJson(response, 200, gateway.status());
      return;
    }

    if (url.pathname === "/api/model/generate" && request.method === "POST") {
      const body = await readJson(request);
      const result = await gateway.generate(body);
      sendJson(response, result.ok ? 200 : 502, result);
      return;
    }

    if (url.pathname === "/api/image/status" && request.method === "GET") {
      sendJson(response, 200, imageGateway.status());
      return;
    }

    if (url.pathname === "/api/image/generate" && request.method === "POST") {
      const body = await readJson(request);
      const result = await generateImage(body);
      sendJson(response, result.ok ? 200 : 502, result);
      return;
    }

    if (url.pathname === "/api/xhs/collect" && request.method === "POST") {
      const body = await readJson(request);
      const result = await collectXhs(body);
      sendJson(response, result.ok ? 200 : 500, result);
      return;
    }

    if (url.pathname === "/api/douyin/collect" && request.method === "POST") {
      const body = await readJson(request);
      const result = await collectDouyin(body);
      sendJson(response, result.ok ? 200 : 500, result);
      return;
    }

    if (url.pathname === "/api/video/tts" && request.method === "POST") {
      const body = await readJson(request);
      const result = await generateTts(body);
      sendJson(response, result.ok ? 200 : 500, result);
      return;
    }

    if (url.pathname === "/api/video/convert-mp4" && request.method === "POST") {
      const body = await readBinary(request);
      const result = await convertVideoToMp4(body, url.searchParams.get("filename"));

      if (!result.ok) {
        sendJson(response, result.statusCode ?? 500, result);
        return;
      }

      response.writeHead(200, {
        "content-type": "video/mp4",
        "x-video-filename": encodeURIComponent(result.filename)
      });
      createReadStream(result.filePath).pipe(response);
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      sendJson(response, 404, { ok: false, error: "Unknown API endpoint" });
      return;
    }

    if (url.pathname.startsWith("/generated-images/")) {
      await serveGeneratedImage(url.pathname, response);
      return;
    }

    if (url.pathname.startsWith("/generated-audio/")) {
      await serveGeneratedAudio(url.pathname, response);
      return;
    }

    await serveStatic(url.pathname, response);
  } catch (error) {
    sendJson(response, 500, { ok: false, error: error.message });
  }
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`Serving app and model gateway on http://0.0.0.0:${port}/\n`);
});

async function serveStatic(pathname, response) {
  const safePath = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const requestedPath = safePath === "/" ? "/index.html" : safePath;
  const filePath = join(root, requestedPath);
  const fileStat = await stat(filePath).catch(() => null);

  if (!fileStat?.isFile()) {
    response.writeHead(404, { "content-type": "text/plain;charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, { "content-type": mimeTypes[extname(filePath)] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(response);
}

async function serveGeneratedImage(pathname, response) {
  const filename = normalize(decodeURIComponent(pathname.replace("/generated-images/", ""))).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(generatedImagesDir, filename);
  const fileStat = await stat(filePath).catch(() => null);

  if (!fileStat?.isFile()) {
    response.writeHead(404, { "content-type": "text/plain;charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, { "content-type": mimeTypes[extname(filePath)] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(response);
}

async function serveGeneratedAudio(pathname, response) {
  const filename = normalize(decodeURIComponent(pathname.replace("/generated-audio/", ""))).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(generatedAudioDir, filename);
  const fileStat = await stat(filePath).catch(() => null);

  if (!fileStat?.isFile()) {
    response.writeHead(404, { "content-type": "text/plain;charset=utf-8" });
    response.end("Not found");
    return;
  }

  response.writeHead(200, { "content-type": mimeTypes[extname(filePath)] ?? "audio/mp4" });
  createReadStream(filePath).pipe(response);
}

async function readJson(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function readBinary(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "content-type": "application/json;charset=utf-8" });
  response.end(JSON.stringify(payload));
}

async function collectXhs(input = {}) {
  const profileUrl = String(input.profileUrl ?? "").trim();
  const limit = Math.max(1, Math.min(20, Number(input.limit) || 10));

  if (!profileUrl) {
    return { ok: false, error: "缺少小红书主页链接" };
  }

  const out = join(root, "data/imports/latest-xhs-import.json");
  const args = [
    "scripts/collect-xhs.mjs",
    "--profile-url",
    profileUrl,
    "--limit",
    String(limit),
    "--scan-limit",
    String(limit),
    "--assume-ready",
    "true",
    "--login-wait-ms",
    "90000",
    "--out",
    out
  ];
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env
  });
  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const exitCode = await new Promise((resolve) => {
    child.on("close", resolve);
  });

  if (exitCode !== 0) {
    return {
      ok: false,
      error: stderr || stdout || `采集进程退出：${exitCode}`
    };
  }

  const payload = JSON.parse(await readFile(out, "utf8"));
  return {
    ok: true,
    payload,
    stdout
  };
}

async function collectDouyin(input = {}) {
  const profileUrl = String(input.profileUrl ?? "").trim();
  const keyword = String(input.keyword ?? "").trim();
  const sourceType = input.sourceType === "keyword" ? "keyword" : "account";
  const limit = Math.max(1, Math.min(20, Number(input.limit) || 10));

  if (!profileUrl && !keyword) {
    return { ok: false, error: "缺少抖音主页链接或关键词" };
  }

  const out = join(root, "data/imports/latest-douyin-import.json");
  const args = [
    "scripts/collect-douyin.mjs",
    "--source-type",
    sourceType,
    "--limit",
    String(limit),
    "--scan-limit",
    String(limit),
    "--assume-ready",
    "true",
    "--login-wait-ms",
    "90000",
    "--out",
    out
  ];

  if (profileUrl) {
    args.push("--profile-url", profileUrl);
  }

  if (keyword) {
    args.push("--keyword", keyword);
  }

  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env
  });
  let stdout = "";
  let stderr = "";

  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const exitCode = await new Promise((resolve) => {
    child.on("close", resolve);
  });

  if (exitCode !== 0) {
    return {
      ok: false,
      error: stderr || stdout || `采集进程退出：${exitCode}`
    };
  }

  const payload = JSON.parse(await readFile(out, "utf8"));
  return {
    ok: true,
    payload,
    stdout
  };
}

async function generateImage(input = {}) {
  const result = await imageGateway.generate(input);

  if (!result.ok) {
    return result;
  }

  await mkdir(generatedImagesDir, { recursive: true });

  const savedImages = [];
  for (let index = 0; index < result.images.length; index += 1) {
    const image = result.images[index];

    if (image.kind === "base64") {
      const filename = makeImageFilename(input, index);
      const localPath = join(generatedImagesDir, filename);
      await writeFile(localPath, Buffer.from(image.base64, "base64"));
      savedImages.push({
        kind: "file",
        mime: image.mime,
        filename,
        src: `/generated-images/${filename}`
      });
      continue;
    }

    savedImages.push(image);
  }

  return {
    ...result,
    images: savedImages
  };
}

async function generateTts(input = {}) {
  const script = String(input.script ?? "").trim();

  if (!script) {
    return { ok: false, error: "口播稿不能为空" };
  }

  await mkdir(generatedAudioDir, { recursive: true });
  const base = `${safeFilename(input.packageId || "text-video")}-${Date.now()}`;
  const speechResult = await speechGateway.generate({
    script,
    model: input.model,
    voiceId: input.voiceId,
    speed: input.speed,
    volume: input.volume,
    pitch: input.pitch,
    intensity: input.intensity,
    timbre: input.timbre
  });

  if (speechResult.ok) {
    const mp3Path = join(generatedAudioDir, `${base}.mp3`);
    await writeFile(mp3Path, speechResult.audio);

    return {
      ok: true,
      audio: {
        filename: `${base}.mp3`,
        src: `/generated-audio/${base}.mp3`,
        mime: speechResult.mime,
        provider: speechResult.provider,
        model: speechResult.model,
        voiceId: speechResult.voiceId,
        latencyMs: speechResult.latencyMs
      }
    };
  }

  const aiffPath = join(generatedAudioDir, `${base}.aiff`);
  const m4aPath = join(generatedAudioDir, `${base}.m4a`);
  const voice = String(input.voice ?? "Ting-Ting").trim() || "Ting-Ting";
  const rate = String(Math.max(120, Math.min(260, Number(input.rate) || 185)));
  const sayResult = await runCommand("/usr/bin/say", ["-v", voice, "-r", rate, "-o", aiffPath, script]);

  if (!sayResult.ok) {
    return {
      ok: false,
      error: speechResult.error ? `MiniMax 语音失败：${speechResult.error}；本机兜底也失败：${sayResult.error || "TTS 生成失败"}` : sayResult.error || "TTS 生成失败",
      speechFailure: speechResult
    };
  }

  const convertResult = await runCommand("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", aiffPath, m4aPath]);

  if (!convertResult.ok) {
    return { ok: false, error: convertResult.error || "音频转换失败" };
  }

  return {
    ok: true,
    audio: {
      filename: `${base}.m4a`,
      src: `/generated-audio/${base}.m4a`,
      mime: "audio/mp4",
      provider: "macos-say-fallback",
      speechFailure: speechResult.error ?? "",
      voice,
      rate: Number(rate)
    }
  };
}

async function convertVideoToMp4(buffer, requestedFilename = "") {
  if (!buffer?.length) {
    return { ok: false, statusCode: 400, error: "缺少待转换视频文件" };
  }

  const ffmpegPath = await commandPath("ffmpeg");

  if (!ffmpegPath) {
    return {
      ok: false,
      statusCode: 501,
      error: "当前电脑没有安装 ffmpeg，无法把 WebM 转成 MP4。"
    };
  }

  await mkdir(generatedVideosDir, { recursive: true });
  const base = `${safeFilename(requestedFilename || "text-video")}-${Date.now()}`;
  const webmPath = join(generatedVideosDir, `${base}.webm`);
  const mp4Filename = `${base}.mp4`;
  const mp4Path = join(generatedVideosDir, mp4Filename);

  await writeFile(webmPath, buffer);

  const result = await runCommand(ffmpegPath, [
    "-y",
    "-hide_banner",
    "-i",
    webmPath,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    mp4Path
  ]);

  if (!result.ok) {
    return { ok: false, statusCode: 500, error: result.error || "MP4 转换失败" };
  }

  return {
    ok: true,
    filename: mp4Filename,
    filePath: mp4Path
  };
}

async function commandPath(command) {
  const result = await runCommand("/usr/bin/which", [command]);

  if (result.ok) {
    return result.stdout.trim();
  }

  if (command === "ffmpeg") {
    return ffmpegStatic || "";
  }

  return "";
}

async function runCommand(command, args) {
  const child = spawn(command, args, { cwd: root, env: process.env });
  let stdout = "";
  let stderr = "";

  child.stdout?.on("data", (chunk) => {
    stdout += chunk.toString();
  });

  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const exitCode = await new Promise((resolve) => {
    child.on("close", resolve);
  });

  return exitCode === 0 ? { ok: true, stdout } : { ok: false, stdout, error: stderr || `${command} 退出：${exitCode}` };
}

function makeImageFilename(input, index) {
  const packageId = safeFilename(input.packageId || "graphic");
  const assetId = safeFilename(input.assetId || "cover");
  const stamp = Date.now();
  return `${packageId}-${assetId}-${stamp}-${index + 1}.jpg`;
}

function safeFilename(value) {
  return String(value ?? "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "image";
}
