import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRemixPrompt,
  buildMethodologyModelPrompt,
  buildMethodologyTestTopics,
  buildGenerationBrief,
  createMethodologyVersion,
  createMethodologyVersionFromModel,
  createProductProfile,
  draftMethodologyFromSamples,
  evaluateMethodologyRecipe,
  formatMethodologyRecipe,
  formatVideoScriptFramework,
  selectAnalysisSamples
} from "../src/domain/contentStrategy.js";

const now = new Date("2026-04-24T12:00:00+08:00");

function sample(id, publishedAt, metrics = {}) {
  return {
    id,
    platform: "xiaohongshu",
    accountId: "account-1",
    title: `样本 ${id}`,
    body: "先提出痛点，再展示使用场景，最后给出行动建议。",
    publishedAt,
    source: "assisted",
    metrics: {
      likes: 0,
      comments: 0,
      saves: 0,
      shares: 0,
      ...metrics
    },
    assets: [],
    tags: []
  };
}

test("creates a product profile with required standard fields and optional advanced fields", () => {
  const profile = createProductProfile({
    name: "星空香薰灯",
    images: ["product-main.png"],
    usage: "睡前打开 20 分钟，配合香薰片使用。",
    coreEffect: "营造放松氛围并降低睡前刷手机冲动。",
    targetAudience: "睡眠浅、需要放松仪式感的年轻女性",
    sellingPoints: ["真实星空投影", "低噪运行"],
    priceSpec: "199 元 / 标准款",
    cautions: "孕期与宠物家庭先确认香薰片成分。",
    painPoints: ["卧室氛围单调", "睡前难以放松"],
    usageScenarios: ["睡前 20 分钟", "周末独处"],
    differentiators: ["比普通小夜灯更有沉浸感"],
    forbiddenClaims: ["治疗失眠"],
    tonePreference: "温柔、克制、真实体验感",
    imageAssets: [
      { name: "front.png", mime: "image/png", data: "data:image/png;base64,front" },
      { name: "box.jpg", mime: "image/jpeg", data: "data:image/jpeg;base64,box" }
    ],
    imageData: "data:image/png;base64,abc",
    imageMime: "image/png",
    imageFileName: "product-main.png"
  });

  assert.equal(profile.status, "ready");
  assert.equal(profile.standard.name, "星空香薰灯");
  assert.deepEqual(profile.advanced.forbiddenClaims, ["治疗失眠"]);
  assert.equal(profile.advanced.imageAssets.length, 2);
  assert.equal(profile.advanced.imageAssets[1].name, "box.jpg");
  assert.equal(profile.advanced.imageData, "data:image/png;base64,abc");
  assert.equal(profile.advanced.imageFileName, "product-main.png");
});

test("rejects a product profile when a required standard field is missing", () => {
  assert.throws(
    () =>
      createProductProfile({
        name: "",
        images: [],
        usage: "每天使用。",
        coreEffect: "提升效率。",
        targetAudience: "个人用户",
        sellingPoints: [],
        priceSpec: "未定",
        cautions: "无"
      }),
    /产品名称不能为空/
  );
});

test("selects recent top-performing and latest samples without duplicates", () => {
  const samples = [
    sample("old-hit", "2025-12-01T12:00:00+08:00", { likes: 9999 }),
    sample("recent-1", "2026-04-23T12:00:00+08:00", { likes: 10 }),
    sample("recent-2", "2026-04-22T12:00:00+08:00", { likes: 30, comments: 40 }),
    sample("recent-3", "2026-04-21T12:00:00+08:00", { likes: 20, saves: 100 }),
    sample("recent-4", "2026-04-20T12:00:00+08:00", { likes: 5, shares: 60 })
  ];

  const result = selectAnalysisSamples(samples, {
    now,
    monthsBack: 3,
    topLimit: 2,
    latestLimit: 3
  });

  assert.equal(result.windowStart, "2026-01-24");
  assert.deepEqual(
    result.selected.map((item) => item.sample.id),
    ["recent-3", "recent-4", "recent-1", "recent-2"]
  );
  assert.equal(result.selected.find((item) => item.sample.id === "old-hit"), undefined);
  assert.deepEqual(result.selected.find((item) => item.sample.id === "recent-3").reasons, [
    "top-performing"
  ]);
});

test("selects all available samples for benchmark accounts without a recent window", () => {
  const samples = [
    sample("old-hit", "2025-10-01T12:00:00+08:00", { likes: 999 }),
    sample("recent-low", "2026-04-23T12:00:00+08:00", { likes: 1 })
  ];

  const result = selectAnalysisSamples(samples, {
    now,
    monthsBack: "all",
    topLimit: 1,
    latestLimit: 1
  });

  assert.equal(result.useRecentWindow, false);
  assert.equal(result.windowStart, "");
  assert.deepEqual(
    result.selected.map((item) => item.sample.id),
    ["old-hit", "recent-low"]
  );
});

test("prioritizes playback or view count when ranking keyword samples", () => {
  const samples = [
    sample("high-like", "2026-04-22T12:00:00+08:00", { likes: 9999 }),
    sample("high-view", "2026-04-21T12:00:00+08:00", { views: 100, likes: 1 }),
    sample("old-view", "2025-10-21T12:00:00+08:00", { views: 100000 })
  ];

  const result = selectAnalysisSamples(samples, {
    now,
    monthsBack: 3,
    topLimit: 2,
    latestLimit: 0
  });

  assert.equal(result.useRecentWindow, true);
  assert.deepEqual(
    result.selected.map((item) => item.sample.id),
    ["high-view", "high-like"]
  );
});

test("falls back to available samples when the recent window is empty", () => {
  const samples = [
    sample("old-1", "2025-10-22T12:00:00+08:00", { likes: 10 }),
    sample("old-2", "2025-10-21T12:00:00+08:00", { comments: 20 }),
    sample("old-3", "2025-08-28T12:00:00+08:00", { shares: 10 })
  ];

  const result = selectAnalysisSamples(samples, {
    now,
    monthsBack: 3,
    topLimit: 2,
    latestLimit: 2,
    fallbackToAvailableWhenEmpty: true
  });

  assert.equal(result.windowStart, "2026-01-24");
  assert.equal(result.recentSampleCount, 0);
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(
    result.selected.map((item) => item.sample.id),
    ["old-2", "old-3", "old-1"]
  );
});

test("creates methodology versions without mutating the previous version", () => {
  const base = {
    id: "method-1",
    layer: "account",
    platform: "xiaohongshu",
    title: "账号 A 图文方法论",
    status: "active",
    versions: [
      {
        version: 1,
        createdAt: "2026-04-24T00:00:00.000Z",
        summary: "旧版总结",
        keywords: ["松弛感"],
        titlePatterns: ["痛点 + 场景"],
        contentStructures: ["问题-体验-建议"],
        explosiveReasons: ["场景具体"],
        updateFrequency: "每周 3 次",
        differentiators: ["个人体验"],
        sourceSampleIds: ["sample-1"],
        sampleSelectionRule: "旧样本选择依据",
        videoScriptFramework: {
          opening: "痛点开头",
          scene: "睡前场景",
          misconception: "误区",
          turn: "转折",
          method: "方法",
          case: "案例",
          ending: "结尾"
        },
        sourceVideoInsights: [
          {
            sampleId: "sample-1",
            title: "旧样本",
            reasons: ["top-performing"],
            hook: "痛点开头",
            structure: "痛点-方法",
            proof: "体验",
            interaction: "点赞10",
            mechanism: "痛点前置",
            boundary: "不能照搬原句",
            transferHint: "换成产品场景"
          }
        ],
        methodologyRecipe: {
          observations: ["旧观察"],
          evidence: ["旧证据"],
          mechanisms: ["旧机制"],
          boundaries: ["旧边界"],
          productTransfers: ["旧迁移"],
          generationRules: ["旧规则"]
        },
        remixPrompt: "旧版 Prompt"
      }
    ]
  };

  const next = createMethodologyVersion(base, {
    summary: "新版总结",
    keywords: ["松弛感", "睡前仪式"],
    titlePatterns: ["人群 + 痛点 + 结果"],
    contentStructures: ["痛点-产品-行动建议"],
    explosiveReasons: ["场景更强"],
    updateFrequency: "每周 4 次",
    differentiators: ["真实产品图"],
    sourceSampleIds: ["sample-2"],
    sampleSelectionRule: "新版样本选择依据",
    videoScriptFramework: {
      opening: "一句话点中失眠痛点",
      scene: "晚上躺下还是清醒",
      misconception: "以为只能硬熬",
      turn: "先建立睡前提示",
      method: "贴上产品，关灯，留白",
      case: "自己的睡前观察",
      ending: "引导收藏"
    },
    sourceVideoInsights: [],
    methodologyRecipe: {
      observations: ["新版观察"],
      evidence: ["新版证据"],
      mechanisms: ["新版机制"],
      boundaries: ["新版边界"],
      productTransfers: ["新版迁移"],
      generationRules: ["新版规则"]
    },
    remixPrompt: "新版二创 Prompt"
  });

  assert.equal(base.versions.length, 1);
  assert.equal(next.versions.length, 2);
  assert.equal(next.versions[1].version, 2);
  assert.equal(next.versions[0].summary, "旧版总结");
  assert.equal(next.versions[1].remixPrompt, "新版二创 Prompt");
  assert.equal(next.versions[1].videoScriptFramework.opening, "一句话点中失眠痛点");
  assert.equal(next.versions[1].methodologyRecipe.mechanisms[0], "新版机制");
});

test("builds a generation brief with methodology citations", () => {
  const brief = buildGenerationBrief({
    productProfileId: "product-1",
    channel: "graphic",
    platform: "xiaohongshu",
    methodologyIds: ["platform-xhs", "account-a", "product-lamp"],
    goal: "生成一篇睡前场景小红书发布包"
  });

  assert.deepEqual(brief.methodologyCitations, [
    { methodologyId: "platform-xhs", order: 1 },
    { methodologyId: "account-a", order: 2 },
    { methodologyId: "product-lamp", order: 3 }
  ]);
  assert.equal(brief.status, "draft");
});

test("drafts an account methodology from selected samples and keeps source citations", () => {
  const selected = [
    {
      sample: {
        ...sample("sample-1", "2026-04-23T12:00:00+08:00", { likes: 400, comments: 80 }),
        tags: ["睡前仪式", "松弛感"],
        title: "睡前 20 分钟，我终于不刷手机了"
      },
      reasons: ["top-performing"]
    },
    {
      sample: {
        ...sample("sample-2", "2026-04-22T12:00:00+08:00", { likes: 120, saves: 60 }),
        tags: ["睡前仪式", "卧室氛围"],
        title: "卧室氛围感提升，真的会影响入睡"
      },
      reasons: ["latest"]
    }
  ];

  const methodology = draftMethodologyFromSamples({
    layer: "account",
    platform: "xiaohongshu",
    title: "账号 A 方法论",
    selectedSamples: selected
  });

  assert.equal(methodology.layer, "account");
  assert.equal(methodology.versions[0].sourceSampleIds.length, 2);
  assert.equal(methodology.versions[0].keywords[0], "睡前仪式");
  assert.match(methodology.versions[0].summary, /2 条样本/);
  assert.deepEqual(methodology.versions[0].titlePatterns, ["场景/人群 + 痛点 + 结果"]);
  assert.match(methodology.versions[0].sampleSelectionRule, /对标账号模式/);
  assert.equal(methodology.versions[0].sourceVideoInsights.length, 2);
  assert.match(methodology.versions[0].sourceVideoInsights[0].mechanism, /信任机制|痛点前置机制/);
  assert.match(methodology.versions[0].sourceVideoInsights[0].boundary, /不要照搬/);
  assert.match(methodology.versions[0].sourceVideoInsights[0].transferHint, /产品|睡前/);
  assert.match(formatMethodologyRecipe(methodology.versions[0].methodologyRecipe), /证据：/);
  assert.match(methodology.versions[0].methodologyRecipe.generationRules.join(" "), /产品/);
  assert.match(methodology.versions[0].remixPrompt, /不得照搬原视频原句/);
  assert.match(formatVideoScriptFramework(methodology.versions[0].videoScriptFramework), /开头：/);
});

test("builds an editable remix prompt from a methodology version", () => {
  const prompt = buildRemixPrompt({
    title: "睡眠贴关键词方法论",
    version: {
      sampleSelectionRule: "关键词近 3 个月按播放量优先。",
      keywords: ["睡眠贴", "睡前仪式"],
      contentStructures: ["痛点 - 场景 - 方法 - 案例 - 行动建议"],
      explosiveReasons: ["评论区需求明确"],
      videoScriptFramework: {
        opening: "反常识开头",
        scene: "睡前刷手机场景",
        misconception: "误以为只能靠意志力",
        turn: "先做环境提示",
        method: "2 个步骤",
        case: "自己的观察",
        ending: "引导评论"
      }
    }
  });

  assert.match(prompt, /睡眠贴关键词方法论/);
  assert.match(prompt, /反常识开头/);
  assert.match(prompt, /证据链与爆款机制/);
  assert.match(prompt, /创作配方/);
  assert.match(prompt, /保留可复用结构，不保留原作者表达/);
});

test("evaluates methodology recipe and generates ten test topics", () => {
  const methodology = draftMethodologyFromSamples({
    layer: "account",
    platform: "xiaohongshu",
    title: "调梦师方法论",
    selectedSamples: [
      {
        sample: {
          ...sample("recipe-sample", "2026-04-23T12:00:00+08:00", { likes: 300, comments: 80 }),
          title: "你不是睡不着，是睡前大脑没关机",
          body: "先指出误区，再给一个睡前动作。"
        },
        reasons: ["top-performing"]
      }
    ]
  });
  const version = methodology.versions[0];
  const report = evaluateMethodologyRecipe(version);
  const topics = buildMethodologyTestTopics({
    product: {
      standard: {
        name: "晚安精油贴",
        usage: "贴即可",
        targetAudience: "失眠人群",
        sellingPoints: ["简单有效"]
      }
    },
    methodologyTitle: methodology.title,
    version,
    count: 10
  });

  assert.equal(report.status, "ready");
  assert.equal(topics.length, 10);
  assert.match(topics[0].prompt, /调梦师方法论/);
  assert.match(topics[0].prompt, /晚安精油贴/);
  assert.ok(topics.every((topic) => topic.mechanism && topic.boundary && topic.transfer));
});

test("creates a new methodology version from structured model json", () => {
  const base = draftMethodologyFromSamples({
    layer: "keyword",
    platform: "douyin",
    title: "睡眠贴关键词方法论",
    selectedSamples: [
      {
        sample: sample("sample-model", "2026-04-23T12:00:00+08:00", { views: 2000, comments: 30 }),
        reasons: ["top-performing"]
      }
    ]
  });
  const next = createMethodologyVersionFromModel(
    base,
    JSON.stringify({
      summary: "模型总结的爆款共性",
      sampleSelectionRule: "按播放和评论优先",
      keywords: ["睡眠贴", "睡前仪式"],
      titlePatterns: ["痛点 + 反常识"],
      contentStructures: ["痛点 - 场景 - 方法 - 案例"],
      explosiveReasons: ["开头直接"],
      updateFrequency: "每周 3 条",
      differentiators: ["真实体验"],
      sourceVideoInsights: [
        {
          sampleId: "sample-model",
          title: "样本",
          hook: "反常识",
          structure: "痛点-方法",
          proof: "体验",
          interaction: "播放2000",
          mechanism: "先否定误区再给方法",
          boundary: "黑底大字不是核心",
          transferHint: "换成睡前贴的使用场景"
        }
      ],
      methodologyRecipe: {
        observations: ["反常识开头反复出现"],
        evidence: ["样本播放2000且评论高"],
        mechanisms: ["先否定误区再给方法"],
        boundaries: ["黑底大字不是核心"],
        productTransfers: ["换成睡前贴的使用场景"],
        generationRules: ["开头先否定错误判断"]
      },
      videoScriptFramework: { opening: "反常识开头", scene: "睡前场景", misconception: "误区", turn: "转折", method: "方法", case: "案例", ending: "结尾" },
      remixPrompt: "模型生成的二创 Prompt"
    })
  );

  assert.equal(next.versions.length, 2);
  assert.equal(next.versions[1].summary, "模型总结的爆款共性");
  assert.equal(next.versions[1].videoScriptFramework.opening, "反常识开头");
  assert.equal(next.versions[1].sourceVideoInsights[0].mechanism, "先否定误区再给方法");
  assert.equal(next.versions[1].methodologyRecipe.boundaries[0], "黑底大字不是核心");
  assert.equal(next.versions[1].remixPrompt, "模型生成的二创 Prompt");
});

test("builds a methodology model prompt with selected samples", () => {
  const localMethodology = draftMethodologyFromSamples({
    layer: "account",
    platform: "xiaohongshu",
    title: "账号方法论",
    selectedSamples: [{ sample: sample("prompt-sample", "2026-04-23T12:00:00+08:00", { likes: 20 }), reasons: ["latest"] }]
  });
  const prompt = buildMethodologyModelPrompt({
    account: { platform: "xiaohongshu", handle: "调梦师" },
    localMethodology,
    selectedSamples: [{ sample: sample("prompt-sample", "2026-04-23T12:00:00+08:00", { likes: 20 }), reasons: ["latest"] }]
  });

  assert.match(prompt, /只输出 JSON/);
  assert.match(prompt, /methodologyRecipe/);
  assert.match(prompt, /能否稳定生成 10 条新选题/);
  assert.match(prompt, /prompt-sample/);
});
