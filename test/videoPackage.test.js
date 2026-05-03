import test from "node:test";
import assert from "node:assert/strict";
import { applyVideoMaterialModelDraft, createVideoFinishedPackage, createVideoMaterialPackage } from "../src/domain/videoPackage.js";

const product = {
  id: "product-1",
  standard: {
    name: "晚安精油贴",
    images: ["sleep-patch.png"],
    usage: "贴即可",
    coreEffect: "通过味道解决失眠问题。",
    targetAudience: "失眠人群",
    sellingPoints: ["简单有效"],
    priceSpec: "69 元 10 贴",
    cautions: "无"
  },
  advanced: {
    forbiddenClaims: ["治疗失眠"],
    tonePreference: "温柔、克制、真实体验感"
  }
};

const methodology = {
  id: "method-1",
  title: "调梦师账号方法论",
  versions: [
    {
      version: 2,
      summary: "前 3 秒先给睡前情绪入口，再进入产品使用场景。",
      keywords: ["睡前仪式", "助眠好物", "卧室香薰"],
      titlePatterns: ["前 3 秒钩子 + 场景结果"],
      contentStructures: ["钩子 - 痛点 - 使用动作 - 感受 - 行动建议"],
      explosiveReasons: ["开头具体", "场景强"],
      differentiators: ["真实产品图", "不夸大功效"],
      sourceSampleIds: ["sample-1"],
      methodologyRecipe: {
        observations: ["反常识开头有效"],
        evidence: ["sample-1 评论高"],
        mechanisms: ["反常识机制：先推翻用户熟悉判断"],
        boundaries: ["不要照搬原句和黑底大字"],
        productTransfers: ["把结构迁移成睡前动作 + 产品提示物"],
        generationRules: ["产品后置出现"]
      }
    }
  ]
};

test("creates a video material package with script, subtitles, storyboard and fallback files", () => {
  const materialPackage = createVideoMaterialPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一条睡前口播视频素材包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  assert.equal(materialPackage.channel, "video-material");
  assert.match(materialPackage.hook, /睡前/);
  assert.match(materialPackage.script, /晚安精油贴/);
  assert.match(materialPackage.script, /反常识机制/);
  assert.doesNotMatch(materialPackage.script, /治疗失眠/);
  assert.equal(materialPackage.subtitles.kind, "srt");
  assert.equal(materialPackage.storyboard.length, 4);
  assert.equal(materialPackage.materialFiles.length, 4);
  assert.match(materialPackage.materialFiles.find((file) => file.id === "production-brief").content, /创作配方/);
  assert.equal(materialPackage.methodologyCitations[0].version, 2);
});

test("creates a video finished package with provider job and fallback material package", () => {
  const materialPackage = createVideoMaterialPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一条睡前口播视频素材包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  const finishedPackage = createVideoFinishedPackage({
    materialPackage,
    mode: "background",
    provider: "local-fallback",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  assert.equal(finishedPackage.channel, "video-finished");
  assert.equal(finishedPackage.mode, "background");
  assert.equal(finishedPackage.providerJob.status, "fallback-ready");
  assert.match(finishedPackage.videoDescription, /背景视频/);
  assert.equal(finishedPackage.fallbackMaterialPackageId, materialPackage.id);
  assert.equal(finishedPackage.downloads.length, 6);
  assert.ok(finishedPackage.downloads.some((file) => file.id === "finished-brief"));
  assert.ok(finishedPackage.downloads.some((file) => file.id === "assembly-outline"));
});

test("creates a text sync finished video package with verified screen text", () => {
  const materialPackage = createVideoMaterialPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一条睡前口播视频素材包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });
  const finishedPackage = createVideoFinishedPackage({
    materialPackage,
    mode: "text-sync",
    provider: "local-text-renderer",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  assert.equal(finishedPackage.mode, "text-sync");
  assert.equal(finishedPackage.providerJob.status, "render-ready");
  assert.match(finishedPackage.providerJob.currentStep, /MP4/);
  assert.equal(finishedPackage.textVideoSpec.verification.normalizedEqual, true);
  assert.match(finishedPackage.videoDescription, /全文同步文字视频/);
});

test("applies structured model output to video material package", () => {
  const materialPackage = createVideoMaterialPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一条睡前口播视频素材包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });
  const enhanced = applyVideoMaterialModelDraft(materialPackage, {
    product,
    model: "minimax2.8",
    modelText: JSON.stringify({
      titleCandidates: ["模型视频标题"],
      hooks: ["如果你晚上越躺越清醒"],
      title: "模型视频标题",
      hook: "如果你晚上越躺越清醒",
      script: "如果你晚上越躺越清醒\n可以先把睡前动作减到一个。",
      subtitlePacing: "每 4 秒一句",
      storyboard: [{ step: 1, duration: "0-3s", frame: "床头产品", narration: "如果你晚上越躺越清醒", visualPrompt: "浅色床头" }],
      bgmSuggestion: "轻柔环境音",
      tags: ["睡眠贴"],
      commentPrompt: "你睡前会乱想吗？"
    })
  });

  assert.equal(enhanced.title, "模型视频标题");
  assert.equal(enhanced.hook, "如果你晚上越躺越清醒");
  assert.match(enhanced.script, /睡前动作/);
  assert.equal(enhanced.storyboard.length, 1);
  assert.equal(enhanced.subtitlePacing, "每 4 秒一句");
});
