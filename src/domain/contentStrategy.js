import { listFromValue, parseStructuredModelOutput, stringFromValue } from "./structuredModelOutput.js";

const requiredStandardFields = [
  ["name", "产品名称不能为空"],
  ["usage", "使用方法不能为空"],
  ["coreEffect", "核心作用不能为空"],
  ["targetAudience", "目标人群不能为空"],
  ["priceSpec", "价格/规格不能为空"],
  ["cautions", "注意事项不能为空"]
];

const defaultAdvancedFields = {
  painPoints: [],
  usageScenarios: [],
  differentiators: [],
  forbiddenClaims: [],
  tonePreference: ""
};

const defaultVideoScriptFramework = {
  opening: "一句话点中用户痛点或提出反常识判断",
  scene: "描述目标用户熟悉的具体场景",
  misconception: "指出大多数人的错误做法",
  turn: "提出新的核心判断",
  method: "给出 2-3 个具体步骤或判断标准",
  case: "用自己的案例、观察或产品使用场景证明",
  ending: "引导评论、收藏、私信或关注"
};

const defaultMethodologyRecipe = {
  observations: ["样本反复出现的选题、开头、结构和互动共性，而不是泛泛总结。"],
  evidence: ["必须引用具体样本、互动数据、评论或正文细节，说明判断从哪里来。"],
  mechanisms: ["说明真正起作用的爆款机制：心理触发、身份冲突、反常识、信任建立或需求暴露。"],
  boundaries: ["指出不能照搬的表面特征，例如原句、包装、偶然热点或不适配的账号人设。"],
  productTransfers: ["把对标打法翻译成自己的产品、人群、场景、案例和卖点，保留机制，不保留表达。"],
  generationRules: ["下一条内容必须按可执行规则生成：开头怎么写、场景怎么换、产品何时出现、结尾如何引导。"]
};

const topicAngles = [
  {
    prefix: "你不是",
    suffix: "做不好，是少了一个开始动作",
    hook: "你不是不需要{productName}，你是睡前少了一个让身体进入状态的提示。"
  },
  {
    prefix: "很多",
    suffix: "第一步就做反了",
    hook: "很多{targetAudience}一上来就想立刻改变结果，但真正容易开始的是先做{usage}。"
  },
  {
    prefix: "别把",
    suffix: "想得太复杂",
    hook: "{productName}最适合被放进一个简单流程里，而不是被说成万能方案。"
  },
  {
    prefix: "我最看重",
    suffix: "这一点",
    hook: "我最看重的不是把话说满，而是{sellingPoint}，每天能重复才有意义。"
  },
  {
    prefix: "如果你也是",
    suffix: "，先试这个小动作",
    hook: "如果你也是{targetAudience}，先别急着追求完美，今晚只做一个动作。"
  }
];

export function createProductProfile(input) {
  for (const [field, message] of requiredStandardFields) {
    if (!String(input[field] ?? "").trim()) {
      throw new Error(message);
    }
  }

  if (!Array.isArray(input.images) || input.images.length === 0) {
    throw new Error("产品图片不能为空");
  }

  if (!Array.isArray(input.sellingPoints) || input.sellingPoints.length === 0) {
    throw new Error("卖点不能为空");
  }

  const now = new Date().toISOString();
  const imageAssets = normalizeImageAssets(input.imageAssets);

  return {
    id: makeId("product"),
    status: "ready",
    createdAt: now,
    updatedAt: now,
    standard: {
      name: input.name.trim(),
      images: [...input.images],
      usage: input.usage.trim(),
      coreEffect: input.coreEffect.trim(),
      targetAudience: input.targetAudience.trim(),
      sellingPoints: [...input.sellingPoints],
      priceSpec: input.priceSpec.trim(),
      cautions: input.cautions.trim()
    },
    advanced: {
      ...defaultAdvancedFields,
      painPoints: [...(input.painPoints ?? [])],
      usageScenarios: [...(input.usageScenarios ?? [])],
      differentiators: [...(input.differentiators ?? [])],
      forbiddenClaims: [...(input.forbiddenClaims ?? [])],
      tonePreference: String(input.tonePreference ?? "").trim(),
      imageAssets,
      imageData: String(input.imageData ?? "").trim(),
      imageMime: String(input.imageMime ?? "").trim(),
      imageFileName: String(input.imageFileName ?? "").trim()
    }
  };
}

function normalizeImageAssets(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => ({
      name: String(item?.name ?? "").trim(),
      mime: String(item?.mime ?? "").trim(),
      data: String(item?.data ?? "").trim()
    }))
    .filter((item) => item.name && item.data);
}

export function selectAnalysisSamples(samples, options = {}) {
  const now = options.now ?? new Date();
  const monthsBack = options.monthsBack ?? 3;
  const topLimit = options.topLimit ?? 10;
  const latestLimit = options.latestLimit ?? 10;
  const fallbackToAvailableWhenEmpty = options.fallbackToAvailableWhenEmpty ?? false;
  const useRecentWindow = monthsBack !== null && monthsBack !== false && monthsBack !== "all";
  const windowStartDate = useRecentWindow ? subtractMonths(now, monthsBack) : null;
  const windowStart = windowStartDate ? formatDate(windowStartDate) : "";

  const recentSamples = useRecentWindow ? samples.filter((sample) => {
    const publishedAt = new Date(sample.publishedAt);
    return Number.isFinite(publishedAt.getTime()) && publishedAt >= windowStartDate && publishedAt <= now;
  }) : samples;
  const analysisPool = recentSamples.length > 0 || !fallbackToAvailableWhenEmpty || !useRecentWindow ? recentSamples : samples;

  const topSamples = [...analysisPool]
    .sort((a, b) => hotnessScore(b) - hotnessScore(a))
    .slice(0, topLimit);

  const latestSamples = [...analysisPool]
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, latestLimit);

  const selected = [];
  const seen = new Set();

  for (const topSample of topSamples) {
    selected.push({ sample: topSample, reasons: ["top-performing"] });
    seen.add(topSample.id);
  }

  for (const latestSample of latestSamples) {
    if (!seen.has(latestSample.id)) {
      selected.push({ sample: latestSample, reasons: ["latest"] });
      seen.add(latestSample.id);
    }
  }

  return {
    windowStart,
    fallbackUsed: useRecentWindow && recentSamples.length === 0 && fallbackToAvailableWhenEmpty && samples.length > 0,
    useRecentWindow,
    recentSampleCount: recentSamples.length,
    selected
  };
}

export function createMethodologyVersion(methodology, versionInput) {
  const versions = methodology.versions.map((version) => clone(version));
  const latestVersion = versions.reduce((max, version) => Math.max(max, version.version), 0);
  const previousVersion = versions[versions.length - 1] ?? {};
  const videoScriptFramework = normalizeVideoScriptFramework(
    versionInput.videoScriptFramework ?? previousVersion.videoScriptFramework
  );
  const sourceVideoInsights = normalizeSourceVideoInsights(
    versionInput.sourceVideoInsights ?? previousVersion.sourceVideoInsights
  );
  const methodologyRecipe = normalizeMethodologyRecipe(
    versionInput.methodologyRecipe ?? previousVersion.methodologyRecipe
  );
  const sampleSelectionRule = String(
    versionInput.sampleSelectionRule ?? previousVersion.sampleSelectionRule ?? ""
  ).trim();
  const baseVersion = {
    summary: versionInput.summary ?? previousVersion.summary ?? "",
    keywords: [...(versionInput.keywords ?? previousVersion.keywords ?? [])],
    titlePatterns: [...(versionInput.titlePatterns ?? previousVersion.titlePatterns ?? [])],
    contentStructures: [...(versionInput.contentStructures ?? previousVersion.contentStructures ?? [])],
    explosiveReasons: [...(versionInput.explosiveReasons ?? previousVersion.explosiveReasons ?? [])],
    updateFrequency: versionInput.updateFrequency ?? previousVersion.updateFrequency ?? "",
    differentiators: [...(versionInput.differentiators ?? previousVersion.differentiators ?? [])],
    sourceSampleIds: [...(versionInput.sourceSampleIds ?? previousVersion.sourceSampleIds ?? [])],
    sampleSelectionRule,
    sourceVideoInsights,
    videoScriptFramework,
    methodologyRecipe
  };

  return {
    ...methodology,
    versions: [
      ...versions,
      {
        version: latestVersion + 1,
        createdAt: new Date().toISOString(),
        ...baseVersion,
        remixPrompt:
          String(versionInput.remixPrompt ?? "").trim() ||
          buildRemixPrompt({
            title: methodology.title,
            version: baseVersion
          })
      }
    ]
  };
}

export function buildGenerationBrief(input) {
  return {
    id: makeId("brief"),
    status: "draft",
    createdAt: new Date().toISOString(),
    productProfileId: input.productProfileId,
    channel: input.channel,
    platform: input.platform,
    goal: input.goal,
    methodologyCitations: input.methodologyIds.map((methodologyId, index) => ({
      methodologyId,
      order: index + 1
    }))
  };
}

export function draftMethodologyFromSamples(input) {
  const selectedSamples = input.selectedSamples ?? [];
  const samples = selectedSamples.map((item) => item.sample);
  const keywords = rankKeywords(samples);
  const sourceSampleIds = samples.map((sample) => sample.id);
  const sourceVideoInsights = buildSourceVideoInsights(selectedSamples);
  const videoScriptFramework = normalizeVideoScriptFramework(input.videoScriptFramework);
  const sampleSelectionRule = buildSampleSelectionRule({
    layer: input.layer,
    platform: input.platform,
    selectedSamples
  });
  const methodologyRecipe = buildMethodologyRecipe({
    selectedSamples,
    sourceVideoInsights,
    sampleSelectionRule
  });
  const version = {
    version: 1,
    createdAt: new Date().toISOString(),
    summary: `基于 ${samples.length} 条样本生成，优先学习高互动内容和最近稳定输出。`,
    keywords,
    titlePatterns: ["场景/人群 + 痛点 + 结果"],
    contentStructures: ["痛点引入 - 具体场景 - 产品/方法 - 行动建议"],
    explosiveReasons: inferExplosiveReasons(selectedSamples),
    updateFrequency: "待补充，需结合账号近 3 个月发布节奏确认",
    differentiators: ["保留真实产品和真实场景，不伪造产品效果"],
    sourceSampleIds,
    sampleSelectionRule,
    sourceVideoInsights,
    videoScriptFramework,
    methodologyRecipe
  };

  return {
    id: makeId("methodology"),
    layer: input.layer,
    platform: input.platform,
    title: input.title,
    status: "draft",
    versions: [
      {
        ...version,
        remixPrompt: buildRemixPrompt({
          title: input.title,
          version
        })
      }
    ]
  };
}

export function buildRemixPrompt({ title = "二创方法论", version = {} } = {}) {
  const framework = normalizeVideoScriptFramework(version.videoScriptFramework);
  const recipe = normalizeMethodologyRecipe(version.methodologyRecipe);
  const keywords = (version.keywords ?? []).slice(0, 8).join("、") || "待补充";
  const structures = (version.contentStructures ?? []).join("；") || "痛点 - 场景 - 方法 - 案例 - 行动建议";
  const reasons = (version.explosiveReasons ?? []).join("；") || "样本不足，需要人工补充爆款原因";

  return [
    `你是内容策略分析师。请基于「${title}」和采集到的热视频样本，生成不照搬原句的二创内容。`,
    "核心标准：不要写读后感式总结，要输出能指导下一条内容的创作配方。",
    "",
    "一、样本选择依据",
    version.sampleSelectionRule || "说明为什么这些视频值得参考，包括播放/点赞/评论/收藏/发布时间/关键词匹配度。",
    "",
    "二、证据链与爆款机制",
    `观察：${recipe.observations.join("；")}`,
    `证据：${recipe.evidence.join("；")}`,
    `判断：${recipe.mechanisms.join("；")}`,
    `边界：${recipe.boundaries.join("；")}`,
    `迁移：${recipe.productTransfers.join("；")}`,
    `生成规则：${recipe.generationRules.join("；")}`,
    "",
    "三、爆款共性",
    `关键词：${keywords}`,
    `内容结构：${structures}`,
    `爆的原因：${reasons}`,
    "",
    "四、口播骨架",
    `开头：${framework.opening}`,
    `场景：${framework.scene}`,
    `误区：${framework.misconception}`,
    `转折：${framework.turn}`,
    `方法：${framework.method}`,
    `案例：${framework.case}`,
    `结尾：${framework.ending}`,
    "",
    "五、二创要求",
    "不得照搬原视频原句，只学习结构和用户洞察。",
    "必须替换成我的产品、目标用户、使用场景和真实案例。",
    "保留可复用结构，不保留原作者表达。",
    "先说明这个打法适合我的产品哪一部分、哪一部分不能借，再生成内容。",
    "避免夸大承诺、绝对化效果和医疗化表达。",
    "",
    "六、生成要求",
    "输出 5 个标题、3 个开头钩子、1 条完整口播稿、标签和评论区引导。"
  ].join("\n");
}

export function formatMethodologyRecipe(recipe) {
  const normalized = normalizeMethodologyRecipe(recipe);

  return [
    `观察：${normalized.observations.join("；")}`,
    `证据：${normalized.evidence.join("；")}`,
    `判断：${normalized.mechanisms.join("；")}`,
    `边界：${normalized.boundaries.join("；")}`,
    `迁移：${normalized.productTransfers.join("；")}`,
    `生成规则：${normalized.generationRules.join("；")}`
  ].join("\n");
}

export function evaluateMethodologyRecipe(version = {}) {
  const recipe = normalizeMethodologyRecipe(version.methodologyRecipe);
  const insights = normalizeSourceVideoInsights(version.sourceVideoInsights);
  const hasSpecificEvidence = recipe.evidence.some((item) => /\d|样本|播放|点赞|评论|收藏|正文|标题|证据/u.test(item));
  const checks = [
    {
      id: "observation",
      label: "观察",
      passed: recipe.observations.length > 0,
      detail: recipe.observations[0] ?? ""
    },
    {
      id: "evidence",
      label: "证据",
      passed: hasSpecificEvidence || insights.some((insight) => insight.interaction || insight.proof),
      detail: recipe.evidence[0] ?? ""
    },
    {
      id: "mechanism",
      label: "判断/机制",
      passed: recipe.mechanisms.some((item) => /机制|触发|冲突|信任|反常识|代入|痛点/u.test(item)),
      detail: recipe.mechanisms[0] ?? ""
    },
    {
      id: "boundary",
      label: "边界",
      passed: recipe.boundaries.some((item) => /不|不能|避免|边界|照搬/u.test(item)),
      detail: recipe.boundaries[0] ?? ""
    },
    {
      id: "transfer",
      label: "产品迁移",
      passed: recipe.productTransfers.some((item) => /产品|场景|人群|案例|卖点|使用/u.test(item)),
      detail: recipe.productTransfers[0] ?? ""
    },
    {
      id: "generation",
      label: "生成规则",
      passed: recipe.generationRules.some((item) => /开头|场景|产品|结尾|生成|内容/u.test(item)),
      detail: recipe.generationRules[0] ?? ""
    }
  ];
  const passed = checks.filter((check) => check.passed).length;

  return {
    status: passed === checks.length ? "ready" : passed >= 4 ? "needs-review" : "weak",
    score: Math.round((passed / checks.length) * 100),
    passed,
    total: checks.length,
    checks,
    summary:
      passed === checks.length
        ? "这套方法论已经具备可执行创作配方的基本要素。"
        : "这套方法论还需要补齐证据、机制、边界或产品迁移，避免停留在泛泛总结。"
  };
}

export function buildMethodologyTestTopics({ product, methodologyTitle = "方法论", version = {}, count = 10 } = {}) {
  const recipe = normalizeMethodologyRecipe(version.methodologyRecipe);
  const framework = normalizeVideoScriptFramework(version.videoScriptFramework);
  const productName = product?.standard?.name ?? "我的产品";
  const targetAudience = product?.standard?.targetAudience ?? "目标用户";
  const usage = product?.standard?.usage ?? "一个低门槛使用动作";
  const sellingPoint = product?.standard?.sellingPoints?.[0] ?? "简单有效";
  const keywords = unique([...(version.keywords ?? []), productName, targetAudience]).slice(0, 6);
  const mechanisms = recipe.mechanisms.length ? recipe.mechanisms : defaultMethodologyRecipe.mechanisms;
  const transfers = recipe.productTransfers.length ? recipe.productTransfers : defaultMethodologyRecipe.productTransfers;
  const boundaries = recipe.boundaries.length ? recipe.boundaries : defaultMethodologyRecipe.boundaries;

  return Array.from({ length: count }, (_, index) => {
    const mechanism = mechanisms[index % mechanisms.length];
    const transfer = transfers[index % transfers.length];
    const boundary = boundaries[index % boundaries.length];
    const keyword = keywords[index % keywords.length] || productName;
    const angle = topicAngles[index % topicAngles.length];

    return {
      id: `topic-${index + 1}`,
      title: `${angle.prefix}${targetAudience}：${keyword}${angle.suffix}`,
      hook: fillTopicTemplate(angle.hook, { productName, targetAudience, usage, sellingPoint, framework }),
      structure: [
        `开头：${framework.opening}`,
        `场景：${framework.scene}`,
        `误区：${framework.misconception}`,
        `转折：${framework.turn}`,
        `方法：${framework.method}`,
        `案例：${framework.case}`,
        `结尾：${framework.ending}`
      ],
      mechanism,
      transfer,
      boundary,
      prompt: `基于「${methodologyTitle}」生成：保留机制「${mechanism}」，迁移为「${transfer}」，注意「${boundary}」。产品是${productName}，使用方法是${usage}，卖点是${sellingPoint}。`
    };
  });
}

export function formatVideoScriptFramework(framework) {
  const normalized = normalizeVideoScriptFramework(framework);

  return [
    `开头：${normalized.opening}`,
    `场景：${normalized.scene}`,
    `误区：${normalized.misconception}`,
    `转折：${normalized.turn}`,
    `方法：${normalized.method}`,
    `案例：${normalized.case}`,
    `结尾：${normalized.ending}`
  ].join("\n");
}

export function createMethodologyVersionFromModel(methodology, modelText) {
  const parsed = parseStructuredModelOutput(modelText);

  if (!parsed) {
    return null;
  }

  const latest = methodology.versions[methodology.versions.length - 1] ?? {};
  const framework = parsed.videoScriptFramework ?? parsed.口播骨架 ?? parsed.scriptFramework ?? {};
  const recipe = parsed.methodologyRecipe ?? parsed.创作配方 ?? parsed.方法论配方 ?? {};
  const recipeInput = {
    observations: recipeList(recipe.observations ?? recipe.观察 ?? parsed.observations ?? parsed.观察, latest.methodologyRecipe?.observations),
    evidence: recipeList(recipe.evidence ?? recipe.证据 ?? parsed.evidence ?? parsed.证据, latest.methodologyRecipe?.evidence),
    mechanisms: recipeList(recipe.mechanisms ?? recipe.机制 ?? recipe.判断 ?? parsed.mechanisms ?? parsed.爆款机制, latest.methodologyRecipe?.mechanisms),
    boundaries: recipeList(recipe.boundaries ?? recipe.边界 ?? recipe.不能照搬 ?? parsed.boundaries, latest.methodologyRecipe?.boundaries),
    productTransfers: recipeList(recipe.productTransfers ?? recipe.迁移 ?? recipe.产品迁移 ?? parsed.productTransfers, latest.methodologyRecipe?.productTransfers),
    generationRules: recipeList(recipe.generationRules ?? recipe.生成规则 ?? parsed.generationRules, latest.methodologyRecipe?.generationRules)
  };
  const hasRecipeInput = Object.values(recipeInput).some((items) => items.length > 0);
  const versionInput = {
    summary: stringFromValue(parsed.summary ?? parsed.爆款共性 ?? parsed.methodologySummary, latest.summary),
    keywords: listFromValue(parsed.keywords ?? parsed.关键词 ?? latest.keywords),
    titlePatterns: listFromValue(parsed.titlePatterns ?? parsed.标题结构 ?? parsed.titles ?? latest.titlePatterns),
    contentStructures: listFromValue(parsed.contentStructures ?? parsed.内容结构 ?? parsed.structures ?? latest.contentStructures),
    explosiveReasons: listFromValue(parsed.explosiveReasons ?? parsed.爆的原因 ?? parsed.爆款原因 ?? latest.explosiveReasons),
    updateFrequency: stringFromValue(parsed.updateFrequency ?? parsed.更新频率, latest.updateFrequency),
    differentiators: listFromValue(parsed.differentiators ?? parsed.差异化定位 ?? parsed.differentiation ?? latest.differentiators),
    sourceSampleIds: latest.sourceSampleIds ?? [],
    sampleSelectionRule: stringFromValue(parsed.sampleSelectionRule ?? parsed.样本选择依据, latest.sampleSelectionRule),
    sourceVideoInsights: normalizeModelInsights(parsed.sourceVideoInsights ?? parsed.样本拆解 ?? latest.sourceVideoInsights),
    methodologyRecipe: hasRecipeInput ? recipeInput : latest.methodologyRecipe,
    videoScriptFramework: {
      opening: stringFromValue(framework.opening ?? framework.开头, latest.videoScriptFramework?.opening),
      scene: stringFromValue(framework.scene ?? framework.场景, latest.videoScriptFramework?.scene),
      misconception: stringFromValue(framework.misconception ?? framework.误区, latest.videoScriptFramework?.misconception),
      turn: stringFromValue(framework.turn ?? framework.转折, latest.videoScriptFramework?.turn),
      method: stringFromValue(framework.method ?? framework.方法, latest.videoScriptFramework?.method),
      case: stringFromValue(framework.case ?? framework.案例, latest.videoScriptFramework?.case),
      ending: stringFromValue(framework.ending ?? framework.结尾, latest.videoScriptFramework?.ending)
    },
    remixPrompt: stringFromValue(parsed.remixPrompt ?? parsed.二创Prompt ?? parsed.二创提示词, latest.remixPrompt)
  };

  return createMethodologyVersion(methodology, versionInput);
}

export function buildMethodologyModelPrompt({ account, selectedSamples, localMethodology }) {
  const latest = localMethodology.versions.at(-1);

  return [
    "任务：methodology-remix",
    "你是内容策略分析师。请基于采集到的热视频样本，输出一套可编辑、可复用的二创方法论。",
    "不要输出读后感式总结。方法论必须能解释为什么爆、哪些不能照搬、怎样迁移到用户自己的产品。",
    "只输出 JSON，不要 Markdown，不要解释。",
    "JSON 字段必须包含：summary, sampleSelectionRule, keywords, titlePatterns, contentStructures, explosiveReasons, updateFrequency, differentiators, sourceVideoInsights, methodologyRecipe, videoScriptFramework, remixPrompt。",
    "methodologyRecipe 必须包含 observations, evidence, mechanisms, boundaries, productTransfers, generationRules。",
    "videoScriptFramework 必须包含 opening, scene, misconception, turn, method, case, ending。",
    "sourceVideoInsights 每项包含 sampleId, title, reasons, hook, structure, proof, interaction, mechanism, boundary, transferHint。",
    "判断标准：能否稳定生成 10 条新选题；能否解释热视频为什么爆；能否指出不能照搬的表面特征；能否把对标打法翻译到产品场景。",
    "二创要求：不得照搬原视频原句；必须替换成用户自己的产品、目标人群、场景和案例；避免夸大承诺和绝对化效果。",
    `采集来源：${JSON.stringify(account ?? {}, null, 2)}`,
    `本地兜底方法论：${JSON.stringify(latest ?? {}, null, 2)}`,
    `样本：${JSON.stringify(
      selectedSamples.map((item) => ({
        sampleId: item.sample.id,
        reasons: item.reasons,
        title: item.sample.title,
        body: item.sample.body,
        publishedAt: item.sample.publishedAt,
        metrics: item.sample.metrics,
        tags: item.sample.tags
      })),
      null,
      2
    )}`
  ].join("\n\n");
}

function rankKeywords(samples) {
  const counts = new Map();

  for (const sample of samples) {
    for (const tag of sample.tags ?? []) {
      const normalized = String(tag).trim();
      if (normalized) {
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      }
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
    .map(([keyword]) => keyword);
}

function inferExplosiveReasons(selectedSamples) {
  const hasTopSample = selectedSamples.some((item) => item.reasons.includes("top-performing"));
  const hasLatestSample = selectedSamples.some((item) => item.reasons.includes("latest"));
  const reasons = [];

  if (hasTopSample) {
    reasons.push("高互动样本说明选题和表达已经被验证");
  }

  if (hasLatestSample) {
    reasons.push("最新样本保留账号近期稳定打法，避免只学偶然爆款");
  }

  return reasons.length > 0 ? reasons : ["样本不足，需人工补充爆款原因"];
}

function buildSampleSelectionRule({ layer, platform, selectedSamples }) {
  const sourceLabel = layer === "keyword" ? "关键词搜索" : "对标账号";
  const platformLabel = platform === "douyin" ? "抖音" : "小红书";
  const reasons = new Set(selectedSamples.flatMap((item) => item.reasons ?? []));
  const reasonText = [
    reasons.has("top-performing") ? "优先选择播放、点赞、评论、收藏等综合表现高的样本" : "",
    reasons.has("latest") ? "同时保留近期内容，避免只学习偶然爆款" : ""
  ].filter(Boolean);

  return `${platformLabel}${sourceLabel}模式，本轮引用 ${selectedSamples.length} 条样本。${reasonText.join("；") || "样本较少，需人工复核。"}${
    layer === "keyword" ? "关键词模式优先筛选近 3 个月样本，并按播放量或互动表现排序。" : "对标账号模式不强制近 3 个月，优先学习账号稳定打法。"
  }`;
}

function buildSourceVideoInsights(selectedSamples) {
  return selectedSamples.map((item) => {
    const sample = item.sample;
    const body = String(sample.body ?? "");
    const hook = inferHook(sample);
    const structure = inferStructure(body);

    return {
      sampleId: sample.id,
      title: sample.title,
      reasons: [...(item.reasons ?? [])],
      hook,
      structure,
      proof: inferProof(body),
      interaction: summarizeMetrics(sample.metrics),
      mechanism: inferMechanism({ sample, body, hook, structure }),
      boundary: inferBoundary({ sample, body }),
      transferHint: inferTransferHint({ sample, body, structure })
    };
  });
}

function buildMethodologyRecipe({ selectedSamples, sourceVideoInsights, sampleSelectionRule }) {
  const sampleCount = selectedSamples.length;
  const topCount = selectedSamples.filter((item) => item.reasons?.includes("top-performing")).length;
  const hookTypes = unique(sourceVideoInsights.map((insight) => insight.hook).filter(Boolean)).slice(0, 3);
  const structures = unique(sourceVideoInsights.map((insight) => insight.structure).filter(Boolean)).slice(0, 3);
  const evidence = sourceVideoInsights
    .slice(0, 6)
    .map((insight) => `${insight.title || insight.sampleId}：${insight.interaction || "暂无互动数据"}，${insight.proof || "证据待补充"}`);

  return normalizeMethodologyRecipe({
    observations: [
      `本轮引用 ${sampleCount} 条样本，其中 ${topCount} 条按高表现入选。`,
      hookTypes.length ? `开头反复出现：${hookTypes.join("；")}` : "开头类型需要人工复核。",
      structures.length ? `内容结构集中在：${structures.join("；")}` : "内容结构需要人工复核。"
    ],
    evidence: evidence.length ? evidence : [sampleSelectionRule],
    mechanisms: unique(sourceVideoInsights.map((insight) => insight.mechanism)).filter(Boolean),
    boundaries: unique(sourceVideoInsights.map((insight) => insight.boundary)).filter(Boolean),
    productTransfers: unique(sourceVideoInsights.map((insight) => insight.transferHint)).filter(Boolean),
    generationRules: [
      "先抽取痛点、反常识或问题式开头，再替换成目标产品对应的人群和场景。",
      "中段保留原样本的结构顺序，但把案例、证据和行动建议全部换成自己的产品信息。",
      "产品不要一上来硬卖，先作为解决动作、场景道具或流程节点自然出现。",
      "结尾用评论、收藏或私信引导验证真实需求，避免绝对化承诺。"
    ]
  });
}

function inferHook(sample) {
  const title = String(sample.title ?? "").trim();

  if (/[？?]/.test(title)) return "问题式开头，用疑问触发自我代入";
  if (/别|不要|不是|其实|真相|误区/.test(title)) return "反常识开头，先打破默认认知";
  if (/我|亲测|终于|真实|体验/.test(title)) return "个人体验开头，用第一人称增强真实感";
  return title ? "痛点或结果前置，先让用户判断是否与自己有关" : "样本标题不足，需人工补充开头类型";
}

function inferStructure(body) {
  const text = String(body ?? "");
  const parts = [];

  if (/痛|难|失眠|焦虑|睡不|问题|困扰/.test(text)) parts.push("痛点");
  if (/场景|晚上|睡前|卧室|床|加班|手机/.test(text)) parts.push("具体场景");
  if (/误区|以为|其实|不是|别/.test(text)) parts.push("误区/转折");
  if (/步骤|方法|先|然后|第一|第二|第三|可以/.test(text)) parts.push("方法步骤");
  if (/我|朋友|客户|案例|亲测|用了/.test(text)) parts.push("案例/体验");

  return parts.length ? `${parts.join(" - ")} - 行动建议` : "痛点 - 场景 - 判断 - 方法 - 行动建议";
}

function inferProof(body) {
  const text = String(body ?? "");

  if (/数据|%|倍|第\d|排行/.test(text)) return "数据或对比";
  if (/截图|记录|评论|反馈/.test(text)) return "用户反馈或评论证据";
  if (/我|亲测|体验|用了/.test(text)) return "第一人称体验";
  return "需要补充可信案例、观察或产品使用证据";
}

function inferMechanism({ sample, body, hook, structure }) {
  const text = `${sample.title ?? ""}\n${body ?? ""}`;

  if (/不是|其实|真相|误区|别|不要/.test(text)) {
    return `反常识机制：先推翻用户熟悉判断，再用 ${structure} 承接解释。`;
  }

  if (/我|亲测|终于|真实|体验|用了/.test(text)) {
    return `信任机制：用第一人称或体验叙事降低广告感，再把行动建议放到后半段。`;
  }

  if (/[？?]/.test(String(sample.title ?? ""))) {
    return `自我代入机制：用问题式标题让用户先判断“是不是我”，再进入具体场景。`;
  }

  return `痛点前置机制：用 ${hook} 先筛出目标人群，再用具体场景和方法提高收藏价值。`;
}

function inferBoundary({ sample, body }) {
  const text = `${sample.title ?? ""}\n${body ?? ""}`;

  if (/热点|明星|挑战|同款/.test(text)) {
    return "不要照搬热点或同款包装，优先抽取背后的情绪冲突和场景需求。";
  }

  if (/治疗|保证|立刻|一定|根治|永久/.test(text)) {
    return "涉及效果承诺的表达不能照搬，需要改成体验、场景和行动建议。";
  }

  return "不要照搬原句、账号人设和视觉包装，只保留痛点、结构和信任建立方式。";
}

function inferTransferHint({ sample, body, structure }) {
  const text = `${sample.title ?? ""}\n${body ?? ""}`;

  if (/睡|失眠|睡前|卧室|床/.test(text)) {
    return `迁移到产品时，把 ${structure} 改写成“睡前具体动作 + 产品作为提示物/流程节点”。`;
  }

  if (/焦虑|压力|放松|情绪/.test(text)) {
    return `迁移到产品时，把情绪问题落到一个可执行场景，不直接承诺结果。`;
  }

  return `迁移到产品时，保留样本的用户洞察，把案例、动作和证据替换为自己的产品使用场景。`;
}

function summarizeMetrics(metrics = {}) {
  const values = [
    ["播放", firstPositiveNumber(metrics.views, metrics.viewCount, metrics.playCount, metrics.plays)],
    ["点赞", metrics.likes],
    ["评论", metrics.comments],
    ["收藏", metrics.saves],
    ["分享", metrics.shares]
  ]
    .map(([label, value]) => [label, number(value)])
    .filter(([, value]) => value > 0)
    .map(([label, value]) => `${label}${value}`);

  return values.join(" / ") || "暂无互动数据";
}

function normalizeVideoScriptFramework(framework = {}) {
  const source = typeof framework === "object" && framework ? framework : {};

  return Object.fromEntries(
    Object.entries(defaultVideoScriptFramework).map(([key, fallback]) => [key, String(source[key] ?? fallback).trim() || fallback])
  );
}

function normalizeMethodologyRecipe(recipe = {}) {
  const source = typeof recipe === "object" && recipe ? recipe : {};

  return Object.fromEntries(
    Object.entries(defaultMethodologyRecipe).map(([key, fallback]) => {
      const items = listFromValue(source[key]);
      return [key, items.length ? items : [...fallback]];
    })
  );
}

function normalizeSourceVideoInsights(insights = []) {
  return Array.isArray(insights)
    ? insights.map((insight) => ({
        sampleId: String(insight.sampleId ?? ""),
        title: String(insight.title ?? ""),
        reasons: Array.isArray(insight.reasons) ? [...insight.reasons] : [],
        hook: String(insight.hook ?? ""),
        structure: String(insight.structure ?? ""),
        proof: String(insight.proof ?? ""),
        interaction: String(insight.interaction ?? ""),
        mechanism: String(insight.mechanism ?? ""),
        boundary: String(insight.boundary ?? ""),
        transferHint: String(insight.transferHint ?? "")
      }))
    : [];
}

function normalizeModelInsights(insights = []) {
  return Array.isArray(insights)
    ? insights.map((insight) => ({
        sampleId: String(insight.sampleId ?? insight.id ?? ""),
        title: String(insight.title ?? ""),
        reasons: listFromValue(insight.reasons ?? insight.reason ?? []),
        hook: String(insight.hook ?? insight.opening ?? ""),
        structure: String(insight.structure ?? ""),
        proof: String(insight.proof ?? insight.trust ?? ""),
        interaction: String(insight.interaction ?? insight.metrics ?? ""),
        mechanism: String(insight.mechanism ?? insight.机制 ?? ""),
        boundary: String(insight.boundary ?? insight.边界 ?? ""),
        transferHint: String(insight.transferHint ?? insight.迁移建议 ?? insight.transfer ?? "")
      }))
    : [];
}

function recipeList(value, fallback) {
  const items = listFromValue(value);
  return items.length ? items : [...(fallback ?? [])];
}

function fillTopicTemplate(template, values) {
  return String(template ?? "").replace(/\{(\w+)\}/g, (_, key) => {
    if (key === "framework") {
      return values.framework.opening;
    }

    return values[key] ?? "";
  });
}

function unique(items) {
  return [...new Set(items.map((item) => String(item ?? "").trim()).filter(Boolean))];
}

function interactionScore(sample) {
  const metrics = sample.metrics ?? {};
  return (
    number(metrics.likes) +
    number(metrics.comments) * 3 +
    number(metrics.saves) * 2 +
    number(metrics.shares) * 3
  );
}

function hotnessScore(sample) {
  const metrics = sample.metrics ?? {};
  const viewScore = firstPositiveNumber(metrics.views, metrics.viewCount, metrics.playCount, metrics.plays);

  if (viewScore > 0) {
    return viewScore * 1000 + interactionScore(sample);
  }

  return interactionScore(sample);
}

function firstPositiveNumber(...values) {
  return values.map(number).find((value) => value > 0) ?? 0;
}

function number(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function subtractMonths(date, months) {
  const copy = new Date(date.getTime());
  copy.setMonth(copy.getMonth() - months);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
