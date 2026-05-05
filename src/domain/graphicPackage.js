import { listFromValue, parseStructuredModelOutput, stringFromValue } from "./structuredModelOutput.js";
import { formatMethodologyRecipe } from "./contentStrategy.js";

export function createGraphicPackage({ product, methodologies, platform, goal, now = new Date() }) {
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
  const sellingPoint = product.standard.sellingPoints[0] ?? "真实好用";
  const scenario = firstKeyword(latestVersions) || "睡前仪式";
  const forbiddenClaims = product.advanced?.forbiddenClaims ?? [];
  const primaryVersion = latestVersions[0].version;
  const recipe = extractRecipeSignals(primaryVersion);
  const tags = unique([
    ...latestVersions.flatMap(({ version }) => version.keywords ?? []),
    productName,
    ...product.standard.sellingPoints
  ]).slice(0, 10);
  const titleCandidates = [
    `${scenario}，我给自己留了一个${productName}`,
    `${product.standard.targetAudience}的晚安小习惯：${sellingPoint}`,
    `睡前不用复杂，${productName}${product.standard.usage}`
  ].map((title) => sanitizeClaims(title, forbiddenClaims));
  const body = sanitizeClaims(
    [
      `最近把睡前流程减到很简单：${product.standard.usage}。`,
      `我想解决的是：${product.standard.coreEffect}`,
      recipe.transfer ? `这次不照搬对标内容的原句，只借它的打法：${recipe.transfer}` : "",
      `${productName}适合${product.standard.targetAudience}，核心感受是${sellingPoint}。`,
      `规格是${product.standard.priceSpec}，用起来不需要额外准备，适合放在床头或包里。`,
      recipe.boundary ? `发布前我会避开这条边界：${recipe.boundary}` : "",
      `如果你也想给晚上留一点安静感，可以先从一个小小的睡前动作开始。`
    ].filter(Boolean).join("\n\n"),
    forbiddenClaims
  );
  const commentPrompt = `你睡前最需要被安放的是脑子、情绪，还是身体？`;
  const publishingAdvice = [
    "封面优先展示真实产品图和睡前场景，不伪造产品效果。",
    `正文结构参考：${primaryVersion.contentStructures[0] ?? "痛点 - 场景 - 产品 - 行动建议"}`,
    recipe.mechanism ? `爆款机制参考：${recipe.mechanism}` : "",
    recipe.boundary ? `不可照搬边界：${recipe.boundary}` : "",
    recipe.transfer ? `产品迁移方式：${recipe.transfer}` : "",
    forbiddenClaims.length > 0 ? `避免使用：${forbiddenClaims.join("、")}` : "避免绝对化、保证有效等表达。"
  ].filter(Boolean);
  const methodologyCitations = latestVersions.map(({ methodology, version }, index) => ({
    methodologyId: methodology.id,
    methodologyTitle: methodology.title,
    version: version.version,
    order: index + 1,
    sourceSampleIds: [...(version.sourceSampleIds ?? [])]
  }));
  const visualPlan = createGraphicVisualPlan({
    product,
    methodologies,
    modelText: "",
    model: ""
  });
  const assets = buildGraphicAssets({
    product,
    title: titleCandidates[0],
    body,
    tags,
    visualPlan
  });

  return {
    id: makeId("graphic"),
    channel: "graphic",
    status: "ready",
    createdAt: now.toISOString(),
    productProfileId: product.id,
    platform,
    goal: String(goal ?? "").trim(),
    titleCandidates,
    selectedTitle: titleCandidates[0],
    body,
    tags,
    commentPrompt,
    publishingAdvice,
    layoutPreview: visualPlan.frames,
    visualPlan,
    assets,
    copyText: buildCopyText(titleCandidates[0], body, tags, commentPrompt),
    methodologyCitations
  };
}

export function applyGraphicVisualPlan(graphicPackage, { product, methodology, modelText = "", model = "" } = {}) {
  if (!graphicPackage?.id) {
    throw new Error("图文包不存在");
  }

  const visualPlan = createGraphicVisualPlan({
    product,
    methodologies: methodology ? [methodology] : [],
    modelText,
    model
  });
  const assets = buildGraphicAssets({
    product,
    title: graphicPackage.selectedTitle,
    body: graphicPackage.body,
    tags: graphicPackage.tags,
    visualPlan
  });
  const visualAdvice = `视觉方案：${visualPlan.direction}`;

  return {
    ...graphicPackage,
    visualPlan,
    layoutPreview: visualPlan.frames,
    assets,
    publishingAdvice: unique([visualAdvice, ...(graphicPackage.publishingAdvice ?? [])]).slice(0, 8)
  };
}

export function applyGraphicModelDraft(graphicPackage, { product, methodology, modelText = "", model = "" } = {}) {
  const parsed = parseStructuredModelOutput(modelText);

  if (!parsed) {
    return applyGraphicVisualPlan(graphicPackage, { product, methodology, modelText, model });
  }

  const titleCandidates = listFromValue(parsed.titleCandidates ?? parsed.titles ?? parsed.标题候选);
  const selectedTitle = stringFromValue(parsed.selectedTitle ?? parsed.title ?? parsed.标题, titleCandidates[0] ?? graphicPackage.selectedTitle);
  const body = stringFromValue(parsed.body ?? parsed.noteBody ?? parsed.正文, graphicPackage.body);
  const tags = listFromValue(parsed.tags ?? parsed.标签);
  const commentPrompt = stringFromValue(parsed.commentPrompt ?? parsed.commentGuide ?? parsed.评论引导, graphicPackage.commentPrompt);
  const publishingAdvice = listFromValue(parsed.publishingAdvice ?? parsed.advice ?? parsed.发布建议);
  const visualPlanText = stringFromValue(parsed.visualPlan ?? parsed.visualDirection ?? parsed.视觉方案, modelText);
  const nextPackage = {
    ...graphicPackage,
    titleCandidates: titleCandidates.length ? titleCandidates : graphicPackage.titleCandidates,
    selectedTitle,
    body,
    tags: tags.length ? tags : graphicPackage.tags,
    commentPrompt,
    publishingAdvice: publishingAdvice.length ? publishingAdvice : graphicPackage.publishingAdvice,
    copyText: buildCopyText(selectedTitle, body, tags.length ? tags : graphicPackage.tags, commentPrompt)
  };
  const visualPackage = applyGraphicVisualPlan(nextPackage, {
    product,
    methodology,
    modelText: visualPlanText,
    model
  });

  return {
    ...visualPackage,
    imagePrompt: stringFromValue(parsed.imagePrompt ?? parsed.生图Prompt ?? parsed.coverPrompt, "")
  };
}

export function applyGeneratedCoverImage(graphicPackage, { imageSrc, imageFilename, prompt, model = "image-01" } = {}) {
  if (!graphicPackage?.id) {
    throw new Error("图文包不存在");
  }

  if (!imageSrc) {
    throw new Error("生图结果为空");
  }

  const palette = paletteByName(graphicPackage.visualPlan?.paletteName);
  const uid = assetUid("ai-cover", graphicPackage.selectedTitle, imageSrc);
  const title = graphicPackage.selectedTitle;
  const tagLine = (graphicPackage.tags ?? []).slice(0, 3).map((tag) => `#${tag}`).join("  ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440" role="img" aria-labelledby="${uid}-title ${uid}-desc">
  <title id="${uid}-title">${escapeXml(title)}</title>
  <desc id="${uid}-desc">MiniMax ${escapeXml(model)} 生成底图，本地叠加标题与标签。</desc>
  <defs>
    <linearGradient id="${uid}-shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${palette.ink}" stop-opacity="0.1"/>
      <stop offset="0.58" stop-color="${palette.ink}" stop-opacity="0.08"/>
      <stop offset="1" stop-color="${palette.ink}" stop-opacity="0.78"/>
    </linearGradient>
    <filter id="${uid}-textShadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="${palette.ink}" flood-opacity="0.38"/>
    </filter>
  </defs>
  <image href="${escapeXml(imageSrc)}" x="0" y="0" width="1080" height="1440" preserveAspectRatio="xMidYMid slice"/>
  <rect width="1080" height="1440" fill="url(#${uid}-shade)"/>
  <rect x="66" y="66" width="948" height="1308" rx="42" fill="none" stroke="${palette.paper}" stroke-width="4" opacity="0.74"/>
  <text x="118" y="150" fill="${palette.paper}" font-size="31" font-family="${sansFont()}" font-weight="900" filter="url(#${uid}-textShadow)">MINIMAX IMAGE-01</text>
  <text x="118" y="198" fill="${palette.paper}" font-size="27" font-family="${sansFont()}" font-weight="800" opacity="0.82">AI GENERATED COVER</text>
  <g filter="url(#${uid}-textShadow)">
    ${textBlock(title, {
      x: 112,
      y: 1062,
      maxUnits: 11,
      maxLines: 3,
      fontSize: 80,
      lineHeight: 94,
      fill: palette.paper,
      family: serifFont(),
      weight: 900
    })}
    <rect x="112" y="1242" width="856" height="72" rx="36" fill="${palette.paper}" opacity="0.92"/>
    <text x="540" y="1288" text-anchor="middle" fill="${palette.ink}" font-size="30" font-family="${sansFont()}" font-weight="900">${escapeXml(tagLine || "AI NOTE COVER")}</text>
  </g>
</svg>`;
  const cover = {
    id: "cover",
    kind: "svg",
    filename: "cover-minimax-image-01.svg",
    title: "MiniMax 封面",
    caption: "image-01 生成底图，本地叠加标题",
    sourceImage: imageSrc,
    sourceFilename: imageFilename,
    prompt,
    model,
    svg
  };

  return {
    ...graphicPackage,
    assets: {
      ...graphicPackage.assets,
      cover
    },
    imageGeneration: {
      status: "ok",
      model,
      text: "MiniMax image-01 已生成封面底图，并叠加本地标题版式。",
      src: imageSrc,
      filename: imageFilename,
      prompt
    }
  };
}

function buildGraphicAssets({ product, title, body, tags, visualPlan }) {
  const productName = product.standard.name;
  const sellingPoints = product.standard.sellingPoints.join(" / ");
  const safeCoreEffect = softenClaim(product.standard.coreEffect);

  return {
    cover: makeCoverAsset({
      product,
      title,
      subtitle: `${productName} · ${sellingPoints}`,
      tags,
      visualPlan
    }),
    supportingImages: [
      makeInfoAsset({
        id: "usage",
        eyebrow: "01 / 使用方法",
        title: "把睡前动作减到一个",
        subtitle: product.standard.usage,
        bullets: ["不用复杂准备", "睡前固定一个动作", "适合床头和差旅场景"],
        product,
        visualPlan,
        variant: "mint"
      }),
      makeInfoAsset({
        id: "effect",
        eyebrow: "02 / 核心感受",
        title: safeCoreEffect,
        subtitle: sellingPoints,
        bullets: ["用味道建立提示感", "把焦点从手机挪开", "保持真实体验表达"],
        product,
        visualPlan,
        variant: "violet"
      }),
      makeInfoAsset({
        id: "spec",
        eyebrow: "03 / 规格提醒",
        title: product.standard.priceSpec,
        subtitle: product.standard.cautions,
        bullets: ["不承诺医疗效果", "发布前检查禁用表达", "人工确认后再发送"],
        product,
        visualPlan,
        variant: "amber"
      })
    ],
    previewText: body,
    tagLine: tags.map((tag) => `#${tag}`).join(" "),
    visualPlan: {
      source: visualPlan.source,
      model: visualPlan.model,
      paletteName: visualPlan.paletteName,
      direction: visualPlan.direction
    }
  };
}

function createGraphicVisualPlan({ product, methodologies = [], modelText = "", model = "" }) {
  const promptText = String(modelText ?? "").trim();
  const latest = methodologies.map((methodology) => latestVersion(methodology)).find(Boolean);
  const recipe = latest ? extractRecipeSignals(latest) : {};
  const palette = choosePalette(promptText, product);
  const productName = product.standard.name;
  const scenario = latest?.keywords?.[0] ?? "睡前仪式";
  const sellingPoint = product.standard.sellingPoints[0] ?? "简单有效";
  const direction =
    extractVisualDirection(promptText) ||
    `${productName}做成睡前场景里的编辑部式图文：真实产品入镜，低饱和夜色，保留大量呼吸感，强调${scenario}和${sellingPoint}。${recipe.boundary ? `避免${recipe.boundary}` : ""}`;

  return {
    source: promptText ? "model-guided" : "local-template",
    model,
    paletteName: palette.name,
    direction: truncate(direction, 120),
    coverNote: promptText ? "模型视觉方案已参与封面和配图重绘" : "本地高级 SVG 模板兜底",
    frames: [
      "封面：产品拟物图 + 大标题 + 睡前场景氛围",
      "配图 1：使用动作拆解",
      "配图 2：核心感受与情绪价值",
      "配图 3：价格规格与发布前提醒"
    ]
  };
}

function extractRecipeSignals(version = {}) {
  const recipe = version.methodologyRecipe ?? {};
  const insight = (version.sourceVideoInsights ?? []).find((item) => item.mechanism || item.boundary || item.transferHint) ?? {};

  return {
    text: formatMethodologyRecipe(recipe),
    mechanism: firstText(recipe.mechanisms) || insight.mechanism || firstText(version.explosiveReasons),
    boundary: firstText(recipe.boundaries) || insight.boundary,
    transfer: firstText(recipe.productTransfers) || insight.transferHint,
    generationRule: firstText(recipe.generationRules)
  };
}

function makeCoverAsset({ product, title, subtitle, tags, visualPlan }) {
  const palette = paletteByName(visualPlan.paletteName);
  const uid = assetUid("cover", title, visualPlan.direction);
  const chips = unique([product.standard.usage, product.standard.sellingPoints[0], product.standard.priceSpec]).slice(0, 3);
  const tagLine = tags.slice(0, 3).map((tag) => `#${tag}`).join("  ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440" role="img" aria-labelledby="${uid}-title ${uid}-desc">
  <title id="${uid}-title">${escapeXml(title)}</title>
  <desc id="${uid}-desc">${escapeXml(visualPlan.direction)}</desc>
  ${svgDefs(uid, palette)}
  <rect width="1080" height="1440" fill="url(#${uid}-bg)"/>
  <rect width="1080" height="1440" fill="url(#${uid}-grain)" opacity="0.16"/>
  <circle cx="904" cy="164" r="216" fill="url(#${uid}-halo)" opacity="0.9"/>
  <path d="M76 1110 C284 1028 330 1206 512 1128 C700 1048 776 890 1012 956 L1012 1368 L76 1368 Z" fill="${palette.paper}" opacity="0.72"/>
  <rect x="72" y="72" width="936" height="1296" rx="42" fill="none" stroke="${palette.ink}" stroke-width="5"/>
  <text x="120" y="150" fill="${palette.signal}" font-size="34" font-family="${sansFont()}" font-weight="800">XIAOHONGSHU NOTE</text>
  <text x="120" y="198" fill="${palette.muted}" font-size="30" font-family="${sansFont()}" font-weight="700">SLEEP RITUAL / PERSONAL USE</text>
  ${textBlock(title, {
    x: 116,
    y: 330,
    maxUnits: 11,
    maxLines: 4,
    fontSize: 86,
    lineHeight: 100,
    fill: palette.ink,
    family: serifFont(),
    weight: 800
  })}
  ${textBlock(subtitle, {
    x: 120,
    y: 760,
    maxUnits: 24,
    maxLines: 2,
    fontSize: 38,
    lineHeight: 50,
    fill: palette.muted,
    family: sansFont(),
    weight: 700
  })}
  ${chips.map((chip, index) => chipPill(chip, 120 + index * 236, 852, uid, palette)).join("")}
  ${productMockup({ x: 552, y: 910, scale: 1.06, product, uid, palette })}
  <rect x="120" y="1238" width="840" height="74" rx="37" fill="${palette.ink}" opacity="0.92"/>
  <text x="540" y="1286" text-anchor="middle" fill="${palette.paper}" font-size="32" font-family="${sansFont()}" font-weight="800">${escapeXml(tagLine || product.standard.name)}</text>
</svg>`;

  return {
    id: "cover",
    kind: "svg",
    filename: "cover.svg",
    title: "封面",
    caption: visualPlan.coverNote,
    svg
  };
}

function makeInfoAsset({ id, eyebrow, title, subtitle, bullets, product, visualPlan, variant }) {
  const palette = paletteByName(visualPlan.paletteName);
  const accent = variantAccent(variant, palette);
  const uid = assetUid(id, title, subtitle);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440" viewBox="0 0 1080 1440" role="img" aria-labelledby="${uid}-title ${uid}-desc">
  <title id="${uid}-title">${escapeXml(title)}</title>
  <desc id="${uid}-desc">${escapeXml(visualPlan.direction)}</desc>
  ${svgDefs(uid, palette)}
  <rect width="1080" height="1440" fill="${palette.paper}"/>
  <rect width="1080" height="1440" fill="url(#${uid}-grain)" opacity="0.12"/>
  <rect x="64" y="64" width="952" height="1312" rx="38" fill="url(#${uid}-panel)" stroke="${palette.ink}" stroke-width="4"/>
  <rect x="112" y="124" width="856" height="228" rx="28" fill="${accent}" opacity="0.96"/>
  <text x="150" y="190" fill="${palette.paper}" font-size="33" font-family="${sansFont()}" font-weight="900">${escapeXml(eyebrow)}</text>
  ${textBlock(title, {
    x: 148,
    y: 270,
    maxUnits: 12,
    maxLines: 2,
    fontSize: 66,
    lineHeight: 76,
    fill: palette.paper,
    family: serifFont(),
    weight: 800
  })}
  ${productMockup({ x: 680, y: 414, scale: 0.72, product, uid, palette })}
  ${textBlock(subtitle || "发布前人工确认", {
    x: 126,
    y: 498,
    maxUnits: 16,
    maxLines: 3,
    fontSize: 56,
    lineHeight: 66,
    fill: palette.ink,
    family: serifFont(),
    weight: 800
  })}
  ${bullets.map((bullet, index) => bulletRow(bullet, index, accent, palette)).join("")}
  <path d="M128 1198 L952 1198" stroke="${palette.ink}" stroke-width="3" stroke-linecap="round" opacity="0.32"/>
  <text x="128" y="1265" fill="${palette.muted}" font-size="30" font-family="${sansFont()}" font-weight="800">NOTE READY</text>
  <text x="952" y="1265" text-anchor="end" fill="${palette.ink}" font-size="30" font-family="${sansFont()}" font-weight="900">${escapeXml(product.standard.name)}</text>
</svg>`;

  return {
    id,
    kind: "svg",
    filename: `${id}.svg`,
    title: eyebrow.replace(/^\d+\s*\/\s*/, ""),
    caption: title,
    svg
  };
}

function svgDefs(uid, palette) {
  return `<defs>
    <linearGradient id="${uid}-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${palette.bgTop}"/>
      <stop offset="0.56" stop-color="${palette.bgMid}"/>
      <stop offset="1" stop-color="${palette.bgBottom}"/>
    </linearGradient>
    <linearGradient id="${uid}-panel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${palette.panelTop}"/>
      <stop offset="1" stop-color="${palette.panelBottom}"/>
    </linearGradient>
    <linearGradient id="${uid}-pack" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${palette.packTop}"/>
      <stop offset="1" stop-color="${palette.packBottom}"/>
    </linearGradient>
    <radialGradient id="${uid}-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${palette.halo}"/>
      <stop offset="1" stop-color="${palette.halo}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="${uid}-grain" width="42" height="42" patternUnits="userSpaceOnUse">
      <path d="M0 41 L42 0 M-10 16 L16 -10 M26 52 L52 26" stroke="${palette.ink}" stroke-width="1" opacity="0.18"/>
    </pattern>
    <filter id="${uid}-shadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="18" dy="22" stdDeviation="16" flood-color="${palette.ink}" flood-opacity="0.22"/>
    </filter>
  </defs>`;
}

function productMockup({ x, y, scale, product, uid, palette }) {
  const productName = product.standard.name;
  const imageName = product.standard.images?.[0] ?? "";
  const imageAsset = Array.isArray(product.advanced?.imageAssets) ? product.advanced.imageAssets[0] : null;
  const imageData = imageAsset?.data ?? product.advanced?.imageData ?? "";
  const uploadedImageName = imageAsset?.name ?? imageName;

  if (imageData) {
    return `<g transform="translate(${x} ${y}) rotate(-8) scale(${scale})" filter="url(#${uid}-shadow)">
    <rect x="0" y="0" width="330" height="400" rx="38" fill="${palette.paper}"/>
    <image href="${escapeXml(imageData)}" x="18" y="18" width="294" height="294" preserveAspectRatio="xMidYMid meet"/>
    <rect x="18" y="18" width="294" height="294" rx="24" fill="none" stroke="${palette.ink}" stroke-width="3" opacity="0.16"/>
    <text x="38" y="354" fill="${palette.ink}" font-size="28" font-family="${sansFont()}" font-weight="900">${escapeXml(truncate(productName, 8))}</text>
    <text x="38" y="384" fill="${palette.ink}" font-size="18" font-family="${sansFont()}" font-weight="800" opacity="0.62">${escapeXml(truncate(uploadedImageName || "UPLOADED IMAGE", 16))}</text>
  </g>`;
  }

  return `<g transform="translate(${x} ${y}) rotate(-8) scale(${scale})" filter="url(#${uid}-shadow)">
    <rect x="0" y="0" width="330" height="400" rx="38" fill="url(#${uid}-pack)"/>
    <rect x="24" y="24" width="282" height="352" rx="28" fill="none" stroke="${palette.paper}" stroke-width="4" opacity="0.54"/>
    <circle cx="260" cy="86" r="32" fill="${palette.paper}" opacity="0.92"/>
    <path d="M266 68 C246 78 246 104 268 116 C248 120 228 106 226 86 C224 66 244 52 266 68 Z" fill="${palette.packBottom}"/>
    ${textBlock(productName, {
      x: 44,
      y: 178,
      maxUnits: 6,
      maxLines: 2,
      fontSize: 46,
      lineHeight: 56,
      fill: palette.paper,
      family: serifFont(),
      weight: 800
    })}
    <text x="44" y="308" fill="${palette.paper}" font-size="24" font-family="${sansFont()}" font-weight="800" opacity="0.82">${escapeXml(imageName || "PRODUCT")}</text>
    <rect x="44" y="326" width="142" height="18" rx="9" fill="${palette.paper}" opacity="0.72"/>
  </g>`;
}

function chipPill(label, x, y, uid, palette) {
  return `<g transform="translate(${x} ${y})">
    <rect width="204" height="64" rx="32" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="3" filter="url(#${uid}-shadow)" opacity="0.96"/>
    <text x="102" y="41" text-anchor="middle" fill="${palette.ink}" font-size="26" font-family="${sansFont()}" font-weight="900">${escapeXml(truncate(label, 9))}</text>
  </g>`;
}

function bulletRow(bullet, index, accent, palette) {
  const y = 720 + index * 142;
  return `<g transform="translate(126 ${y})">
    <rect width="828" height="108" rx="28" fill="${palette.paper}" stroke="${palette.ink}" stroke-width="3" opacity="0.92"/>
    <circle cx="58" cy="54" r="30" fill="${accent}"/>
    <text x="58" y="65" text-anchor="middle" fill="${palette.paper}" font-size="30" font-family="${sansFont()}" font-weight="900">${String(index + 1).padStart(2, "0")}</text>
    <text x="112" y="66" fill="${palette.ink}" font-size="36" font-family="${sansFont()}" font-weight="900">${escapeXml(truncate(bullet, 20))}</text>
  </g>`;
}

function textBlock(value, { x, y, maxUnits, maxLines, fontSize, lineHeight, fill, family, weight }) {
  const lines = wrapText(value, maxUnits, maxLines);
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${fontSize}" font-family="${family}" font-weight="${weight}">${lines
    .map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`)
    .join("")}</text>`;
}

function wrapText(value, maxUnits, maxLines) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    return [""];
  }

  const lines = [];
  let current = "";

  for (const char of text) {
    const next = `${current}${char}`;

    if (current && visualLength(next) > maxUnits) {
      lines.push(current);
      current = char;

      if (lines.length === maxLines) {
        break;
      }
    } else {
      current = next;
    }
  }

  if (lines.length < maxLines && current) {
    lines.push(current);
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }

  const consumed = lines.join("");
  if (consumed.length < text.length && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[，。,.、\s]+$/u, "")}…`;
  }

  return lines;
}

function visualLength(value) {
  return [...String(value ?? "")].reduce((total, char) => total + (/[\u0000-\u00ff]/.test(char) ? 0.55 : 1), 0);
}

function choosePalette(modelText, product) {
  const text = `${modelText} ${product.standard.name} ${product.standard.coreEffect} ${product.advanced?.tonePreference ?? ""}`;

  if (/科技|未来|赛博|智能|实验室|光效|能量/u.test(text)) {
    return palettes.tech;
  }

  if (/森林|植物|草本|绿色|自然/u.test(text)) {
    return palettes.botanical;
  }

  if (/极简|干净|白色|理性|医疗/u.test(text)) {
    return palettes.clean;
  }

  return palettes.tech;
}

function paletteByName(name) {
  return Object.values(palettes).find((palette) => palette.name === name) ?? palettes.tech;
}

function variantAccent(variant, palette) {
  if (variant === "mint") {
    return palette.accent;
  }

  if (variant === "amber") {
    return palette.warm;
  }

  return palette.signal;
}

const palettes = {
  tech: {
    name: "wellness-tech",
    bgTop: "#f9fcf8",
    bgMid: "#dceee8",
    bgBottom: "#a8c7cf",
    panelTop: "#ffffff",
    panelBottom: "#eaf4ef",
    packTop: "#b99be4",
    packBottom: "#6940a0",
    paper: "#f8fffc",
    ink: "#132323",
    muted: "#5f746f",
    accent: "#129587",
    signal: "#6578d7",
    warm: "#b97845",
    halo: "#9de8dc"
  },
  sleepViolet: {
    name: "sleep-violet",
    bgTop: "#fbf4e8",
    bgMid: "#d8e3d8",
    bgBottom: "#4b3b62",
    panelTop: "#fffaf0",
    panelBottom: "#efe5d1",
    packTop: "#b99be4",
    packBottom: "#6a3d8f",
    paper: "#fffaf0",
    ink: "#251c2c",
    muted: "#6d6572",
    accent: "#0f766e",
    signal: "#8b4ea8",
    warm: "#c4812e",
    halo: "#f3c86b"
  },
  botanical: {
    name: "botanical",
    bgTop: "#f7f1e4",
    bgMid: "#cbdcc9",
    bgBottom: "#244f43",
    panelTop: "#fffaf0",
    panelBottom: "#e7ead7",
    packTop: "#a7cfa5",
    packBottom: "#315f52",
    paper: "#fffaf0",
    ink: "#1f2f2a",
    muted: "#637066",
    accent: "#0b6b57",
    signal: "#a35f2b",
    warm: "#bc8c3a",
    halo: "#d6b35d"
  },
  clean: {
    name: "clean",
    bgTop: "#fbf7ef",
    bgMid: "#e2e6df",
    bgBottom: "#2d3f45",
    panelTop: "#fffdf7",
    panelBottom: "#e9e7dd",
    packTop: "#b9c7d6",
    packBottom: "#596b78",
    paper: "#fffdf7",
    ink: "#202726",
    muted: "#66706d",
    accent: "#2d6f73",
    signal: "#8c5b3e",
    warm: "#b98238",
    halo: "#d8bf72"
  }
};

function extractVisualDirection(modelText) {
  if (!modelText.trim()) {
    return "";
  }

  const lines = modelText
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => cleanMarkdown(line))
    .filter(Boolean);
  const visualLine = lines.find((line) => /视觉|画面|构图|封面|色彩|氛围|配色/u.test(line));

  return visualLine ?? lines[0] ?? "";
}

function cleanMarkdown(value) {
  return String(value ?? "")
    .replace(/^#+\s*/u, "")
    .replace(/^[\s>*-]*[【\[]?[^：:\]】]{0,12}[】\]]?[：:]\s*/u, "")
    .trim();
}

function softenClaim(value) {
  return String(value ?? "")
    .replace(/通过味道解决失眠问题。?/gu, "用味道建立一个睡前放松提示")
    .replace(/解决失眠问题。?/gu, "陪伴睡前放松需求")
    .replace(/治疗失眠/gu, "睡前放松")
    .replace(/保证有效/gu, "体验因人而异");
}

function buildCopyText(title, body, tags, commentPrompt) {
  return `${title}\n\n${body}\n\n${tags.map((tag) => `#${tag}`).join(" ")}\n\n评论区：${commentPrompt}`;
}

function firstKeyword(latestVersions) {
  return latestVersions.find(({ version }) => version.keywords?.length)?.version.keywords[0];
}

function latestVersion(methodology) {
  return methodology?.versions?.[methodology.versions.length - 1];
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

function truncate(value, maxLength) {
  const text = String(value ?? "").trim();

  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

function assetUid(id, ...parts) {
  return `${id}-${hashString(parts.join("|"))}`;
}

function hashString(value) {
  let hash = 0;

  for (const char of String(value ?? "")) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }

  return hash.toString(36);
}

function serifFont() {
  return "'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', serif";
}

function sansFont() {
  return "'Avenir Next Condensed', 'DIN Condensed', 'PingFang SC', 'Noto Sans SC', sans-serif";
}

function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function makeId(prefix) {
  if (globalThis.crypto?.randomUUID) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
