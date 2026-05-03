import { formatMethodologyRecipe, formatVideoScriptFramework } from "./contentStrategy.js";
import { listFromValue, parseStructuredModelOutput, stringFromValue } from "./structuredModelOutput.js";
import { createTextSyncVideoSpec } from "./textSyncVideo.js";

export function createVideoMaterialPackage({ product, methodologies, platform, goal, now = new Date() }) {
  if (!product?.id) {
    throw new Error("请选择产品档案");
  }

  if (!Array.isArray(methodologies) || methodologies.length === 0) {
    throw new Error("请选择至少一套方法论");
  }

  const latestVersions = methodologies.map((methodology) => ({
    methodology,
    version: latestVersion(methodology)
  }));
  const productName = product.standard.name;
  const forbiddenClaims = product.advanced?.forbiddenClaims ?? [];
  const scenario = firstKeyword(latestVersions) || "睡前仪式";
  const sellingPoint = product.standard.sellingPoints[0] ?? "简单好用";
  const primaryVersion = latestVersions[0].version;
  const recipe = extractRecipeSignals(primaryVersion);
  const structure =
    primaryVersion.videoScriptFramework
      ? formatVideoScriptFramework(primaryVersion.videoScriptFramework)
      : primaryVersion.contentStructures[0] ?? "钩子 - 痛点 - 使用动作 - 感受 - 行动建议";
  const hook = sanitizeClaims(`睡前这几分钟，我想把${scenario}变简单一点。`, forbiddenClaims);
  const script = sanitizeClaims(
    [
      hook,
      `如果你也是${product.standard.targetAudience}，晚上最难的可能不是躺下，而是让自己慢慢安静下来。`,
      recipe.mechanism ? `这条内容借用的不是原句，而是这个机制：${recipe.mechanism}` : "",
      `我现在会把${productName}放在睡前流程里，${product.standard.usage}`,
      `它主打的是${product.standard.coreEffect}，我最看重的是${sellingPoint}。`,
      recipe.transfer ? `所以产品出现的位置要很轻：${recipe.transfer}` : "",
      `规格是${product.standard.priceSpec}，不需要复杂准备，也不会把睡前动作变得很重。`,
      recipe.boundary ? `有一点我会避开：${recipe.boundary}` : "",
      `你可以先从今晚开始，给自己留一个固定的小动作。`
    ].filter(Boolean).join("\n"),
    forbiddenClaims
  );
  const storyboard = buildStoryboard({ product, hook, sellingPoint, scenario });
  const subtitles = {
    kind: "srt",
    filename: "subtitles.srt",
    content: buildSrt(script)
  };
  const title = sanitizeClaims(`${scenario}口播脚本：${productName}`, forbiddenClaims);
  const tags = unique([
    ...latestVersions.flatMap(({ version }) => version.keywords ?? []),
    productName,
    ...product.standard.sellingPoints
  ]).slice(0, 10);
  const materialFiles = buildMaterialFiles({
    title,
    script,
    subtitles,
    storyboard,
    tags,
    product,
    structure,
    remixPrompt: primaryVersion.remixPrompt ?? "",
    methodologyRecipe: primaryVersion.methodologyRecipe
  });
  const methodologyCitations = latestVersions.map(({ methodology, version }, index) => ({
    methodologyId: methodology.id,
    methodologyTitle: methodology.title,
    version: version.version,
    order: index + 1,
    sourceSampleIds: [...(version.sourceSampleIds ?? [])]
  }));

  return {
    id: makeId("video-material"),
    channel: "video-material",
    status: "ready",
    createdAt: now.toISOString(),
    productProfileId: product.id,
    platform,
    goal: String(goal ?? "").trim(),
    title,
    hook,
    script,
    tags,
    structure,
    methodologyRecipe: primaryVersion.methodologyRecipe ?? null,
    subtitles,
    storyboard,
    materialFiles,
    bgmSuggestion: "轻柔、低频、无明显鼓点，音量压到口播下方。",
    commentPrompt: "你睡前最需要被放下的是压力、手机，还是乱想？",
    methodologyCitations
  };
}

export function createVideoFinishedPackage({ materialPackage, mode = "background", provider = "local-fallback", now = new Date() }) {
  if (!materialPackage?.id) {
    throw new Error("请选择视频素材包");
  }

  const normalizedMode = normalizeFinishedMode(mode);
  const modeLabel =
    normalizedMode === "digital-human" ? "数字人口播视频" : normalizedMode === "text-sync" ? "全文同步文字视频" : "背景视频";
  const videoDescription =
    normalizedMode === "text-sync"
      ? `全文同步文字视频：口播稿原文逐句上屏，不删字、不改字，使用规则随机红字、放大和竖排。`
      : normalizedMode === "digital-human"
      ? `数字人口播视频：使用指定姿态读取口播稿，画面节奏按分镜切换。`
      : `背景视频：使用风景、星空或卧室氛围画面承载口播稿，字幕按 SRT 文件对齐。`;
  const textVideoSpec =
    normalizedMode === "text-sync"
      ? createTextSyncVideoSpec({
          script: materialPackage.script,
          title: materialPackage.title,
          seed: stableSeed(materialPackage.id)
        })
      : null;

  return {
    id: makeId("video-finished"),
    channel: "video-finished",
    status: "fallback-ready",
    createdAt: now.toISOString(),
    materialPackageId: materialPackage.id,
    fallbackMaterialPackageId: materialPackage.id,
    mode: normalizedMode,
    provider,
    title: `${materialPackage.title} · ${modeLabel}`,
    hook: materialPackage.hook,
    script: materialPackage.script,
    videoDescription,
    textVideoSpec,
    providerJob: {
      provider,
      status: normalizedMode === "text-sync" ? "render-ready" : "fallback-ready",
      currentStep:
        normalizedMode === "text-sync"
          ? "全文同步文字视频已生成渲染规格，可一键生成并下载 MP4 成片。"
          : "外部视频服务未接入，已生成可人工制作的本地兜底素材。",
      externalJobId: "",
      errorMessage: "",
      retryCount: 0
    },
    downloads: [
      ...materialPackage.materialFiles.map((file) => ({
        ...file,
        sourceMaterialPackageId: materialPackage.id
      })),
      ...(textVideoSpec
        ? [{
            id: "text-video-spec",
            kind: "json",
            filename: "text-video-spec.json",
            mime: "application/json;charset=utf-8",
            content: JSON.stringify(textVideoSpec, null, 2)
          }]
        : []),
      ...buildFinishedFallbackFiles({ materialPackage, normalizedMode, provider, videoDescription })
    ],
    publishingChecklist: [
      "检查口播稿是否仍有禁用表达或绝对化承诺。",
      normalizedMode === "digital-human" ? "确认数字人姿态、语速和停顿自然。" : "确认背景视频不遮挡字幕，画面节奏稳定。",
      "背景音乐低于口播音量，避免抢人声。",
      "下载成品后人工发布到目标平台。"
    ],
    methodologyCitations: materialPackage.methodologyCitations ?? []
  };
}

function normalizeFinishedMode(mode) {
  if (mode === "digital-human") return "digital-human";
  if (mode === "text-sync") return "text-sync";
  return "background";
}

function buildFinishedFallbackFiles({ materialPackage, normalizedMode, provider, videoDescription }) {
  const checklist = [
    "1. 先检查口播稿是否有禁用表达、绝对化承诺或医疗化表达。",
    "2. 按 storyboard.json 选择画面素材，保证字幕区域干净。",
    "3. 配音音量优先，BGM 只做环境层，不抢人声。",
    normalizedMode === "digital-human" ? "4. 数字人姿态以稳定、自然、少手势为主。" : "4. 背景视频以风景、星空或卧室氛围为主，避免强剧情抢注意力。",
    "5. 导出后人工发布，不自动上传平台。"
  ];

  return [
    {
      id: "finished-brief",
      kind: "text",
      filename: "video-finished-brief.txt",
      mime: "text/plain;charset=utf-8",
      content: [
        `视频方式：${normalizedMode === "digital-human" ? "数字人" : normalizedMode === "text-sync" ? "全文同步文字视频" : "背景视频"}`,
        `服务：${provider}`,
        `标题：${materialPackage.title}`,
        `说明：${videoDescription}`,
        "",
        "制作检查清单：",
        checklist.join("\n")
      ].join("\n")
    },
    {
      id: "assembly-outline",
      kind: "text",
      filename: "assembly-outline.txt",
      mime: "text/plain;charset=utf-8",
      content: [
        "本地成片组装说明",
        "",
        "轨道 1：背景视频或数字人画面",
        "轨道 2：口播音频",
        "轨道 3：SRT 字幕",
        "轨道 4：低音量 BGM",
        "",
        "导出比例：9:16",
        "建议时长：25-45 秒",
        "字幕位置：底部安全区上方，避免遮挡产品。"
      ].join("\n")
    }
  ];
}

export function applyVideoMaterialModelDraft(videoPackage, { product, modelText = "", model = "" } = {}) {
  const parsed = parseStructuredModelOutput(modelText);

  if (!parsed) {
    return videoPackage;
  }

  const titleCandidates = listFromValue(parsed.titleCandidates ?? parsed.titles ?? parsed.标题候选);
  const hooks = listFromValue(parsed.hooks ?? parsed.openingHooks ?? parsed.前三秒钩子);
  const script = sanitizeClaims(stringFromValue(parsed.script ?? parsed.voiceoverScript ?? parsed.口播稿, videoPackage.script), product.advanced?.forbiddenClaims ?? []);
  const tags = listFromValue(parsed.tags ?? parsed.标签);
  const storyboard = normalizeStoryboard(parsed.storyboard ?? parsed.分镜, videoPackage.storyboard);
  const title = sanitizeClaims(stringFromValue(parsed.title ?? parsed.标题, titleCandidates[0] ?? videoPackage.title), product.advanced?.forbiddenClaims ?? []);
  const hook = sanitizeClaims(stringFromValue(parsed.hook ?? parsed.前三秒钩子, hooks[0] ?? videoPackage.hook), product.advanced?.forbiddenClaims ?? []);
  const subtitles = {
    kind: "srt",
    filename: "subtitles.srt",
    content: buildSrt(script)
  };
  const nextTags = tags.length ? tags : videoPackage.tags;
  const materialFiles = buildMaterialFiles({
    title,
    script,
    subtitles,
    storyboard,
    tags: nextTags,
    product,
    structure: videoPackage.structure,
    remixPrompt: stringFromValue(parsed.remixPrompt ?? ""),
    methodologyRecipe: videoPackage.methodologyRecipe
  });

  return {
    ...videoPackage,
    title,
    titleCandidates,
    hook,
    hooks,
    script,
    tags: nextTags,
    subtitles,
    storyboard,
    materialFiles,
    bgmSuggestion: stringFromValue(parsed.bgmSuggestion ?? parsed.BGM建议, videoPackage.bgmSuggestion),
    commentPrompt: stringFromValue(parsed.commentPrompt ?? parsed.评论区引导, videoPackage.commentPrompt),
    subtitlePacing: stringFromValue(parsed.subtitlePacing ?? parsed.字幕节奏, ""),
    modelStructured: {
      status: "ok",
      model,
      parsed
    }
  };
}

function buildStoryboard({ product, hook, sellingPoint, scenario }) {
  return [
    {
      step: 1,
      duration: "0-3s",
      frame: "近景：睡前环境或产品第一眼",
      narration: hook,
      visualPrompt: `${scenario}，安静卧室，真实产品入镜`
    },
    {
      step: 2,
      duration: "3-9s",
      frame: "中景：展示使用动作",
      narration: `${product.standard.usage}`,
      visualPrompt: `${product.standard.name} 使用动作，干净床头，柔和光线`
    },
    {
      step: 3,
      duration: "9-18s",
      frame: "氛围镜头：放松、收尾、夜晚",
      narration: `${product.standard.coreEffect}`,
      visualPrompt: `夜晚氛围，轻柔节奏，突出${sellingPoint}`
    },
    {
      step: 4,
      duration: "18-28s",
      frame: "产品与规格收束",
      narration: `${product.standard.priceSpec}，给自己一个简单的睡前动作。`,
      visualPrompt: `${product.standard.name} 包装和规格，画面留字幕空间`
    }
  ];
}

function extractRecipeSignals(version = {}) {
  const recipe = version.methodologyRecipe ?? {};
  const insight = (version.sourceVideoInsights ?? []).find((item) => item.mechanism || item.boundary || item.transferHint) ?? {};

  return {
    mechanism: firstText(recipe.mechanisms) || insight.mechanism || firstText(version.explosiveReasons),
    boundary: firstText(recipe.boundaries) || insight.boundary,
    transfer: firstText(recipe.productTransfers) || insight.transferHint,
    generationRule: firstText(recipe.generationRules)
  };
}

function normalizeStoryboard(value, fallback) {
  if (!Array.isArray(value) || value.length === 0) {
    return fallback;
  }

  return value.map((item, index) => ({
    step: Number(item.step ?? index + 1),
    duration: String(item.duration ?? item.time ?? `${index * 5}-${index * 5 + 5}s`),
    frame: String(item.frame ?? item.visual ?? item.画面 ?? ""),
    narration: String(item.narration ?? item.script ?? item.旁白 ?? ""),
    visualPrompt: String(item.visualPrompt ?? item.prompt ?? item.画面提示词 ?? "")
  }));
}

function buildSrt(script) {
  return script
    .split("\n")
    .filter(Boolean)
    .map((line, index) => {
      const start = index * 4;
      const end = start + 4;
      return `${index + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${line}`;
    })
    .join("\n\n");
}

function stableSeed(value) {
  return [...String(value ?? "")].reduce((total, char) => total + char.charCodeAt(0), 17);
}

function buildMaterialFiles({ title, script, subtitles, storyboard, tags, product, structure, remixPrompt, methodologyRecipe }) {
  const recipeText = methodologyRecipe ? formatMethodologyRecipe(methodologyRecipe) : "";

  return [
    {
      id: "script",
      kind: "text",
      filename: "voiceover-script.txt",
      mime: "text/plain;charset=utf-8",
      content: `${title}\n\n${script}\n\n标签：${tags.map((tag) => `#${tag}`).join(" ")}`
    },
    {
      id: "subtitles",
      kind: subtitles.kind,
      filename: subtitles.filename,
      mime: "application/x-subrip;charset=utf-8",
      content: subtitles.content
    },
    {
      id: "storyboard",
      kind: "json",
      filename: "storyboard.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(storyboard, null, 2)
    },
    {
      id: "production-brief",
      kind: "text",
      filename: "production-brief.txt",
      mime: "text/plain;charset=utf-8",
      content: [
        `产品：${product.standard.name}`,
        `方法论结构：${structure}`,
        recipeText ? `创作配方：\n${recipeText}` : "",
        remixPrompt ? `二创 Prompt：\n${remixPrompt}` : "",
        `使用方法：${product.standard.usage}`,
        `核心作用：${product.standard.coreEffect}`,
        `注意事项：${product.standard.cautions}`,
        "画面要求：真实、克制、不要夸大效果，字幕区域保持干净。"
      ].filter(Boolean).join("\n")
    }
  ];
}

function formatSrtTime(seconds) {
  const date = new Date(seconds * 1000);
  return date.toISOString().slice(11, 19) + ",000";
}

function latestVersion(methodology) {
  return methodology.versions[methodology.versions.length - 1];
}

function firstKeyword(latestVersions) {
  return latestVersions.find(({ version }) => version.keywords?.length)?.version.keywords[0];
}

function firstText(values = []) {
  return Array.isArray(values) ? String(values.find(Boolean) ?? "").trim() : "";
}

function sanitizeClaims(value, forbiddenClaims) {
  return forbiddenClaims.reduce((text, claim) => text.replaceAll(claim, ""), String(value ?? "")).trim();
}

function unique(values) {
  return [...new Set(values.map((value) => String(value ?? "").trim()).filter(Boolean))];
}

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
