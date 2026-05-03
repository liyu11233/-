export async function getModelGatewayStatus({ fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl("/api/model/status");

  if (!response.ok) {
    throw new Error("模型网关状态读取失败");
  }

  return response.json();
}

export async function requestModelGeneration(input, { fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl("/api/model/generate", {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(input)
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? "模型网关生成失败");
  }

  return payload;
}

export function buildModelPrompt({ task, product, methodology, localPackage }) {
  const methodologyVersion = methodology?.versions?.at(-1) ?? {};
  const remixPrompt = methodologyVersion.remixPrompt ?? "";

  if (task === "graphic-note") {
    return [
      "任务：graphic-note",
      "你是这个个人内容工具里的视觉策划和中文编辑。请基于产品、方法论和本地草稿，输出一个更好的小红书图文包方案。",
      "只输出 JSON，不要 Markdown，不要解释。",
      "JSON 字段必须包含：titleCandidates, selectedTitle, body, tags, commentPrompt, publishingAdvice, visualPlan, imagePrompt。",
      "visualPlan 写成一段具体中文视觉方案，imagePrompt 写成可直接给 image-01 使用的中文生图提示词。",
      "要求：先遵守方法论里的证据链、爆款机制、边界和产品迁移规则，再生成图文；不要写泛泛共鸣文案。",
      "视觉方案要具体到画面，不要输出代码；不夸大、不承诺疗效、不输出禁用表达。",
      `产品：${JSON.stringify(product?.standard ?? {}, null, 2)}`,
      `禁用表达：${JSON.stringify(product?.advanced?.forbiddenClaims ?? [])}`,
      `方法论：${JSON.stringify(methodologyVersion, null, 2)}`,
      remixPrompt ? `可编辑二创 Prompt：\n${remixPrompt}` : "",
      `本地草稿：${JSON.stringify(localPackage ?? {}, null, 2)}`
    ].filter(Boolean).join("\n\n");
  }

  if (task === "video-material-note") {
    return [
      "任务：video-material-note",
      "你是短视频内容策略师。请基于产品、热视频方法论和本地草稿，生成不照搬原视频原句的中文二创口播方案。",
      "只输出 JSON，不要 Markdown，不要解释。",
      "JSON 字段必须包含：titleCandidates, hooks, title, hook, script, subtitlePacing, storyboard, bgmSuggestion, tags, commentPrompt。",
      "storyboard 是数组，每项包含 step, duration, frame, narration, visualPrompt。",
      "要求：先遵守方法论里的证据链、爆款机制、边界和产品迁移规则，再写口播；保留机制，替换为我的产品、用户、场景和案例。",
      "不要照搬原视频原句，不夸大、不承诺疗效、不输出禁用表达。",
      `产品：${JSON.stringify(product?.standard ?? {}, null, 2)}`,
      `禁用表达：${JSON.stringify(product?.advanced?.forbiddenClaims ?? [])}`,
      `方法论：${JSON.stringify(methodologyVersion, null, 2)}`,
      remixPrompt ? `可编辑二创 Prompt：\n${remixPrompt}` : "",
      `本地草稿：${JSON.stringify(localPackage ?? {}, null, 2)}`
    ].filter(Boolean).join("\n\n");
  }

  return [
    `任务：${task}`,
    "请基于下面的产品、方法论和本地草稿，输出一个更好的中文内容版本。",
    "要求：遵守方法论里的证据链、爆款机制、边界和产品迁移规则；不夸大、不承诺疗效、不输出禁用表达；结构清晰，直接可用于个人内容制作。",
    `产品：${JSON.stringify(product?.standard ?? {}, null, 2)}`,
    `禁用表达：${JSON.stringify(product?.advanced?.forbiddenClaims ?? [])}`,
    `方法论：${JSON.stringify(methodologyVersion, null, 2)}`,
    remixPrompt ? `可编辑二创 Prompt：\n${remixPrompt}` : "",
    `本地草稿：${JSON.stringify(localPackage ?? {}, null, 2)}`
  ].filter(Boolean).join("\n\n");
}
