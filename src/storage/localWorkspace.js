import { createWorkspace } from "../domain/workspace.js";
import { buildRemixPrompt } from "../domain/contentStrategy.js";

const storageKey = "batch-content-studio.workspace.v1";

export function loadWorkspace() {
  const raw = globalThis.localStorage?.getItem(storageKey);

  if (!raw) {
    return createWorkspace();
  }

  try {
    return migrateWorkspace({ ...createWorkspace(), ...JSON.parse(raw) });
  } catch {
    return createWorkspace();
  }
}

export function saveWorkspace(workspace) {
  globalThis.localStorage?.setItem(storageKey, JSON.stringify(workspace));
}

export function resetWorkspace() {
  globalThis.localStorage?.removeItem(storageKey);
  return createWorkspace();
}

function migrateWorkspace(workspace) {
  return {
    ...workspace,
    methodologies: (workspace.methodologies ?? []).map(migrateMethodology)
  };
}

function migrateMethodology(methodology) {
  return {
    ...methodology,
    versions: (methodology.versions ?? []).map((version) => migrateMethodologyVersion(methodology, version))
  };
}

function migrateMethodologyVersion(methodology, version) {
  const videoScriptFramework = {
    opening: version.videoScriptFramework?.opening ?? "一句话点中用户痛点或提出反常识判断",
    scene: version.videoScriptFramework?.scene ?? "描述目标用户熟悉的具体场景",
    misconception: version.videoScriptFramework?.misconception ?? "指出大多数人的错误做法",
    turn: version.videoScriptFramework?.turn ?? "提出新的核心判断",
    method: version.videoScriptFramework?.method ?? "给出 2-3 个具体步骤或判断标准",
    case: version.videoScriptFramework?.case ?? "用自己的案例、观察或产品使用场景证明",
    ending: version.videoScriptFramework?.ending ?? "引导评论、收藏、私信或关注"
  };
  const methodologyRecipe = normalizeMethodologyRecipe(version.methodologyRecipe);
  const nextVersion = {
    ...version,
    sampleSelectionRule: version.sampleSelectionRule ?? "旧方法论自动补齐：请在 04 根据样本重新生成或人工编辑。",
    sourceVideoInsights: Array.isArray(version.sourceVideoInsights) ? version.sourceVideoInsights.map(normalizeSourceInsight) : [],
    methodologyRecipe,
    videoScriptFramework
  };

  return {
    ...nextVersion,
    remixPrompt: version.remixPrompt || buildRemixPrompt({ title: methodology.title, version: nextVersion })
  };
}

function normalizeMethodologyRecipe(recipe = {}) {
  return {
    observations: listValue(recipe.observations, ["样本反复出现的选题、开头、结构和互动共性，而不是泛泛总结。"]),
    evidence: listValue(recipe.evidence, ["必须引用具体样本、互动数据、评论或正文细节，说明判断从哪里来。"]),
    mechanisms: listValue(recipe.mechanisms, ["说明真正起作用的爆款机制：心理触发、身份冲突、反常识、信任建立或需求暴露。"]),
    boundaries: listValue(recipe.boundaries, ["指出不能照搬的表面特征，例如原句、包装、偶然热点或不适配的账号人设。"]),
    productTransfers: listValue(recipe.productTransfers, ["把对标打法翻译成自己的产品、人群、场景、案例和卖点，保留机制，不保留表达。"]),
    generationRules: listValue(recipe.generationRules, ["下一条内容必须按可执行规则生成：开头怎么写、场景怎么换、产品何时出现、结尾如何引导。"])
  };
}

function normalizeSourceInsight(insight = {}) {
  return {
    ...insight,
    mechanism: String(insight.mechanism ?? ""),
    boundary: String(insight.boundary ?? ""),
    transferHint: String(insight.transferHint ?? "")
  };
}

function listValue(value, fallback) {
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item ?? "").trim()).filter(Boolean);
    return items.length ? items : fallback;
  }

  const items = String(value ?? "")
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

  return items.length ? items : fallback;
}
