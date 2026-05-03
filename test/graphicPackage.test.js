import test from "node:test";
import assert from "node:assert/strict";
import { applyGeneratedCoverImage, applyGraphicModelDraft, applyGraphicVisualPlan, createGraphicPackage } from "../src/domain/graphicPackage.js";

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
      version: 1,
      summary: "睡前场景 + 温柔香气 + 情绪安放。",
      keywords: ["睡前仪式", "睡眠好物", "卧室香薰"],
      titlePatterns: ["人群/场景 + 情绪结果"],
      contentStructures: ["痛点引入 - 场景画面 - 产品使用 - 行动建议"],
      explosiveReasons: ["情绪价值明确", "使用场景具体"],
      differentiators: ["真实产品图", "不夸大功效"],
      sourceSampleIds: ["sample-1", "sample-2"],
      methodologyRecipe: {
        observations: ["睡前场景反复出现"],
        evidence: ["样本 sample-1 点赞 400"],
        mechanisms: ["反常识机制：先否定错误判断"],
        boundaries: ["不要照搬原句和账号人设"],
        productTransfers: ["迁移为睡前具体动作 + 产品作为提示物"],
        generationRules: ["产品不要一上来硬卖"]
      }
    }
  ]
};

test("creates a graphic package from product and methodology citations", () => {
  const graphicPackage = createGraphicPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一篇睡前场景小红书图文包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  assert.equal(graphicPackage.channel, "graphic");
  assert.equal(graphicPackage.productProfileId, "product-1");
  assert.equal(graphicPackage.platform, "xiaohongshu");
  assert.equal(graphicPackage.titleCandidates.length, 3);
  assert.match(graphicPackage.body, /晚安精油贴/);
  assert.match(graphicPackage.body, /贴即可/);
  assert.match(graphicPackage.body, /产品作为提示物/);
  assert.ok(graphicPackage.tags.includes("睡前仪式"));
  assert.match(graphicPackage.commentPrompt, /睡前/);
  assert.match(graphicPackage.publishingAdvice.join(" "), /反常识机制/);
  assert.match(graphicPackage.publishingAdvice.join(" "), /不可照搬边界/);
  assert.equal(graphicPackage.methodologyCitations[0].methodologyId, "method-1");
  assert.equal(graphicPackage.methodologyCitations[0].version, 1);
  assert.equal(graphicPackage.assets.cover.kind, "svg");
  assert.equal(graphicPackage.assets.supportingImages.length, 3);
  assert.match(graphicPackage.copyText, /#睡前仪式/);
  assert.equal(graphicPackage.visualPlan.source, "local-template");
});

test("keeps forbidden claims out of generated body and advice", () => {
  const graphicPackage = createGraphicPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "不要使用治疗失眠表达",
    now: new Date("2026-04-24T12:00:00+08:00")
  });

  assert.doesNotMatch(graphicPackage.body, /治疗失眠/);
  assert.match(graphicPackage.publishingAdvice.join(" "), /避免使用：治疗失眠/);
});

test("uses model visual guidance to rebuild graphic assets", () => {
  const localPackage = createGraphicPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一篇睡前场景小红书图文包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });
  const enhanced = applyGraphicVisualPlan(localPackage, {
    product,
    methodology,
    model: "minimax2.8",
    modelText: "【视觉方案】：封面用安静卧室和真实产品入镜，紫色包装不要铺满，主色为奶油纸、草本绿和一点月光紫。4 张图分别讲睡前动作、味道提示、规格和发布提醒。"
  });

  assert.equal(enhanced.visualPlan.source, "model-guided");
  assert.equal(enhanced.visualPlan.model, "minimax2.8");
  assert.notEqual(enhanced.assets.cover.svg, localPackage.assets.cover.svg);
  assert.match(enhanced.assets.cover.svg, /真实产品入镜/);
  assert.match(enhanced.assets.cover.caption, /模型视觉方案/);
  assert.equal(enhanced.assets.supportingImages.length, 3);
  assert.match(enhanced.publishingAdvice.join(" "), /视觉方案/);
});

test("can replace the cover with a MiniMax generated image composite", () => {
  const localPackage = createGraphicPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一篇睡前场景小红书图文包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });
  const withCoverImage = applyGeneratedCoverImage(localPackage, {
    imageSrc: "/generated-images/test-cover.jpg",
    imageFilename: "test-cover.jpg",
    prompt: "premium sleep patch cover",
    model: "image-01"
  });

  assert.equal(withCoverImage.imageGeneration.status, "ok");
  assert.equal(withCoverImage.imageGeneration.model, "image-01");
  assert.equal(withCoverImage.imageGeneration.prompt, "premium sleep patch cover");
  assert.equal(withCoverImage.assets.cover.filename, "cover-minimax-image-01.svg");
  assert.match(withCoverImage.assets.cover.svg, /generated-images\/test-cover\.jpg/);
  assert.match(withCoverImage.assets.cover.caption, /image-01/);
});

test("applies structured model output to graphic package fields", () => {
  const localPackage = createGraphicPackage({
    product,
    methodologies: [methodology],
    platform: "xiaohongshu",
    goal: "生成一篇睡前场景小红书图文包",
    now: new Date("2026-04-24T12:00:00+08:00")
  });
  const enhanced = applyGraphicModelDraft(localPackage, {
    product,
    methodology,
    model: "minimax2.8",
    modelText: JSON.stringify({
      titleCandidates: ["模型标题 A", "模型标题 B"],
      selectedTitle: "模型标题 A",
      body: "模型正文",
      tags: ["睡眠贴", "睡前仪式"],
      commentPrompt: "你睡前会做什么？",
      publishingAdvice: ["封面留白"],
      visualPlan: "浅色床头真实产品静物",
      imagePrompt: "中文生图提示词"
    })
  });

  assert.equal(enhanced.selectedTitle, "模型标题 A");
  assert.equal(enhanced.body, "模型正文");
  assert.deepEqual(enhanced.tags, ["睡眠贴", "睡前仪式"]);
  assert.equal(enhanced.commentPrompt, "你睡前会做什么？");
  assert.equal(enhanced.imagePrompt, "中文生图提示词");
});
