import {
  buildMethodologyModelPrompt,
  createMethodologyVersionFromModel,
  createMethodologyVersion,
  createProductProfile,
  draftMethodologyFromSamples,
  buildMethodologyTestTopics,
  evaluateMethodologyRecipe,
  formatMethodologyRecipe,
  selectAnalysisSamples
} from "./domain/contentStrategy.js";
import { buildDouyinSearchUrl, isDouyinPlatform } from "./domain/douyinCollection.js";
import { applyGeneratedCoverImage, applyGraphicModelDraft, createGraphicPackage } from "./domain/graphicPackage.js";
import { createTextSyncVideoSpec } from "./domain/textSyncVideo.js";
import { applyVideoMaterialModelDraft, createVideoFinishedPackage, createVideoMaterialPackage } from "./domain/videoPackage.js";
import {
  addBenchmarkAccount,
  addContentSamples,
  addGraphicPackage,
  addMethodology,
  addProductProfile,
  addVideoFinishedPackage,
  addVideoMaterialPackage,
  updateFormDraft
} from "./domain/workspace.js";
import { parseXiaohongshuClipboard } from "./domain/xiaohongshuImport.js";
import { normalizeXhsAutoImportSamples } from "./domain/xhsAutoImport.js";
import { buildModelPrompt, getModelGatewayStatus, requestModelGeneration } from "./services/modelGatewayClient.js";
import { getImageGatewayStatus, requestImageGeneration } from "./services/imageGatewayClient.js";
import { requestAutoCollection } from "./services/xhsCollectorClient.js";
import { loadWorkspace, resetWorkspace, saveWorkspace } from "./storage/localWorkspace.js";

let workspace = loadWorkspace();
let selectedMethodologyId = workspace.methodologies[0]?.id ?? "";
let activeStage = workspace.formDrafts?.ui?.activeStage ?? routeFromHash();
let contentPath = workspace.formDrafts?.ui?.contentPath ?? (activeStage === "video" ? "video" : "graphic");
let modelGatewayStatus = { configured: false, checking: true, modelCandidates: [] };
let imageGatewayStatus = { configured: false, checking: true, modelCandidates: [] };
let automationState = { status: "idle", message: "等待开始" };
let selectedProductHistoryId = workspace.formDrafts?.ui?.selectedProductHistoryId ?? "";
let selectedAccountHistoryId = workspace.formDrafts?.ui?.selectedAccountHistoryId ?? "";

const root = document.querySelector("#root");
const defaultDrafts = {
  product: {
    name: "晚安精油贴",
    images: "sleep-patch.png",
    imageAssets: "[]",
    imageData: "",
    imageMime: "",
    imageFileName: "",
    usage: "贴即可",
    coreEffect: "通过味道解决失眠问题。",
    targetAudience: "失眠人群",
    sellingPoints: "简单有效",
    priceSpec: "69 元 10 贴",
    cautions: "无",
    forbiddenClaims: "治疗失眠, 保证有效",
    tonePreference: "温柔、克制、真实体验感"
  },
  account: {
    sourceType: "account",
    platform: "xiaohongshu",
    handle: "调梦师",
    url: "https://www.xiaohongshu.com/user/profile/65c340df000000000903c84c"
  },
  sample: {
    title: "睡前闻到这个味道，我开始有了固定的放松仪式",
    body: "前 3 秒先把睡前焦虑说出来，再展示贴上精油贴这个动作。正文围绕睡前仪式、简单动作和真实感受展开。",
    publishedAt: "2026-04-24",
    likes: "0",
    comments: "0",
    saves: "0",
    shares: "0",
    views: "0",
    tags: "睡前仪式, 助眠好物, 卧室香薰"
  },
  autoCollect: {
    limit: "10"
  },
  graphic: {
    goal: "生成一篇睡前场景小红书图文包"
  },
  videoMaterial: {
    goal: "生成一条睡前口播视频素材包"
  },
  videoFinished: {
    provider: "local-fallback",
    mode: "text-sync"
  }
};

function render() {
  root.innerHTML = `
    <main class="shell">
      <header class="topbar">
        <div>
          <p class="eyebrow">M1-M4 Content Workbench</p>
          <h1>批量化内容生成</h1>
        </div>
        <div class="topbar__meta" aria-label="当前工作台统计">
          <span>${workspace.products.length} 产品</span>
          <span>${workspace.accounts.length} 来源</span>
          <span>${workspace.samples.length} 样本</span>
          <span>${workspace.methodologies.length} 方法论</span>
          <span>${workspace.graphicPackages.length} 图文包</span>
          <span>${workspace.videoMaterialPackages.length} 视频素材</span>
          <span>${workspace.videoFinishedPackages.length} 视频成品</span>
          <span>${renderModelStatusBadge()}</span>
          <span>${renderImageStatusBadge()}</span>
        </div>
      </header>

      <div class="app-frame">
        <aside class="workflow-rail" aria-label="工作流">
          ${renderWorkflowNav()}
        </aside>
        <section class="workbench" aria-live="polite">
          ${renderActiveStage()}
        </section>
      </div>
    </main>
  `;

  bindEvents();
}

function renderWorkflowNav() {
  const items = [
    ["setup", "01", "配置", `${workspace.products.length} 产品 / ${workspace.accounts.length} 来源`],
    ["collect", "03", "自动采集", automationState.message],
    ["methodology", "04", "方法论确认", `${workspace.methodologies.length} 套`],
    ["graphic", "G", "图文笔记", `${workspace.graphicPackages.length} 个包`],
    ["video", "V", "视频笔记", `${workspace.videoMaterialPackages.length} 素材 / ${workspace.videoFinishedPackages.length} 成品`]
  ];

  return `
    <div class="rail-brand">
      <span>CONTENT OS</span>
      <strong>个人批量内容台</strong>
    </div>
    <nav class="rail-tabs">
      ${items
        .map(
          ([stage, index, title, meta]) => `
            <button class="rail-tab ${activeStage === stage ? "rail-tab--active" : ""}" data-action="select-stage" data-stage="${stage}" type="button">
              <span>${index}</span>
              <strong>${title}</strong>
              <small>${escapeHtml(meta)}</small>
            </button>
          `
        )
        .join("")}
    </nav>
    <button class="text-button rail-reset" data-action="reset" type="button">清空本地数据</button>
  `;
}

function renderActiveStage() {
  if (activeStage === "collect") {
    return renderCollectStage();
  }

  if (activeStage === "methodology") {
    return renderMethodologyStage();
  }

  if (activeStage === "graphic") {
    contentPath = "graphic";
    return `${renderPathHeader()}${renderGraphicSection()}`;
  }

  if (activeStage === "video") {
    contentPath = "video";
    return `${renderPathHeader()}${renderVideoSections()}`;
  }

  return renderSetupStage();
}

function renderSetupStage() {
  const productDraft = getProductFormDraft();
  const accountDraft = getAccountFormDraft();

  return `
    <div class="stage-hero">
      <div>
        <p class="eyebrow">LOW FREQUENCY SETUP</p>
        <h2>产品与采集来源，只在变化时维护</h2>
      </div>
      ${renderModelGatewayPanel()}
    </div>
    <div class="stage-grid stage-grid--two">
      <section class="panel panel--product">
        <div class="panel__header">
          <p class="section-index">01</p>
          <div>
            <h2>产品档案</h2>
          </div>
        </div>
        <form id="product-form" class="form-grid" data-draft-key="product">
          ${renderProductHistoryPicker()}
          <label>产品名称<input name="name" required value="${escapeAttr(productDraft.name)}" /></label>
          ${renderProductImageField(productDraft)}
          <label>使用方法<textarea name="usage" required>${escapeHtml(productDraft.usage)}</textarea></label>
          <label>核心作用<textarea name="coreEffect" required>${escapeHtml(productDraft.coreEffect)}</textarea></label>
          <label>目标人群<input name="targetAudience" required value="${escapeAttr(productDraft.targetAudience)}" /></label>
          <label>卖点<input name="sellingPoints" required value="${escapeAttr(productDraft.sellingPoints)}" /></label>
          <label>价格/规格<input name="priceSpec" required value="${escapeAttr(productDraft.priceSpec)}" /></label>
          <label>注意事项<textarea name="cautions" required>${escapeHtml(productDraft.cautions)}</textarea></label>
          <label>禁用表达<input name="forbiddenClaims" value="${escapeAttr(productDraft.forbiddenClaims)}" /></label>
          <label>口吻偏好<input name="tonePreference" value="${escapeAttr(productDraft.tonePreference)}" /></label>
          <button class="primary-action" type="submit"><span aria-hidden="true">+</span> 保存</button>
        </form>
        ${renderProductList()}
      </section>

      <section class="panel panel--account">
        <div class="panel__header">
          <p class="section-index">02</p>
          <div>
            <h2>采集来源</h2>
          </div>
        </div>
        <form id="account-form" class="inline-form" data-draft-key="account">
          ${renderAccountHistoryPicker()}
          <select name="sourceType" aria-label="来源类型">
            <option value="account" ${accountDraft.sourceType === "account" ? "selected" : ""}>对标账号</option>
            <option value="keyword" ${accountDraft.sourceType === "keyword" ? "selected" : ""}>关键词</option>
          </select>
          <select name="platform" aria-label="平台">
            <option value="xiaohongshu" ${accountDraft.platform === "xiaohongshu" ? "selected" : ""}>小红书</option>
            <option value="douyin" ${accountDraft.platform === "douyin" ? "selected" : ""}>抖音</option>
          </select>
          <input name="handle" required value="${escapeAttr(accountDraft.handle)}" aria-label="账号名或关键词" />
          <input name="url" value="${escapeAttr(accountDraft.url)}" aria-label="主页链接。抖音关键词可留空自动生成" />
          <button class="secondary-action" type="submit"><span aria-hidden="true">+</span> 保存来源</button>
        </form>
        ${renderAccountList()}
      </section>
    </div>
  `;
}

function renderCollectStage() {
  const autoDraft = getDraft("autoCollect");
  const sampleDraft = getDraft("sample");

  return `
    <div class="stage-hero stage-hero--automation">
      <div>
        <p class="eyebrow">AUTOPILOT</p>
        <h2>自动抓取，自动生成方法论草稿</h2>
      </div>
      <div class="automation-meter">
        <strong>${escapeHtml(automationState.status)}</strong>
        <span>${escapeHtml(automationState.message)}</span>
      </div>
    </div>
    <section class="panel panel--collector-main">
      <form id="auto-collect-form" class="auto-collect-form" data-draft-key="autoCollect">
        <label>采集来源<select name="accountId" ${accountControlState()}>${renderAccountOptions("从 02 选择来源")}</select></label>
        <label>采集数量<input name="limit" type="number" min="1" max="20" value="${escapeAttr(autoDraft.limit)}" ${accountControlState()} /></label>
        <button class="primary-action primary-action--large" type="submit" ${accountControlState()}><span aria-hidden="true">></span> 自动采集并生成方法论草稿</button>
      </form>
      <div class="collector-pipeline">
        <span>账号全量 / 关键词近 3 月</span>
        <span>点击笔记弹窗</span>
        <span>抽取标题/正文/播放量</span>
        <span>按播放量优先排序</span>
        <span>生成 04 草稿</span>
      </div>
    </section>
    <section class="panel panel--sample">
      <div class="panel__header">
        <p class="section-index">03</p>
        <div><h2>样本库</h2></div>
      </div>
      ${renderSampleTable()}
      <details class="manual-fallback">
        <summary>备用：手动导入</summary>
        <form id="sample-form" class="form-grid form-grid--sample" data-draft-key="sample">
          <label>归属来源<select name="accountId" required ${accountControlState()}>${renderAccountOptions("先在 02 添加来源")}</select></label>
          <label>标题<input name="title" required value="${escapeAttr(sampleDraft.title)}" /></label>
          <label>正文/口播<textarea name="body" required>${escapeHtml(sampleDraft.body)}</textarea></label>
          <label>发布时间<input name="publishedAt" required type="date" value="${escapeAttr(sampleDraft.publishedAt)}" /></label>
          <label>点赞<input name="likes" type="number" min="0" value="${escapeAttr(sampleDraft.likes)}" /></label>
          <label>评论<input name="comments" type="number" min="0" value="${escapeAttr(sampleDraft.comments)}" /></label>
          <label>收藏<input name="saves" type="number" min="0" value="${escapeAttr(sampleDraft.saves)}" /></label>
          <label>转发<input name="shares" type="number" min="0" value="${escapeAttr(sampleDraft.shares)}" /></label>
          <label>播放/浏览<input name="views" type="number" min="0" value="${escapeAttr(sampleDraft.views)}" /></label>
          <label>标签<input name="tags" value="${escapeAttr(sampleDraft.tags)}" /></label>
          <button class="secondary-action" type="submit" ${accountControlState()}>导入</button>
        </form>
        <form id="collector-json-form" class="collector-form collector-form--json">
          <label>归属来源<select name="accountId" required ${accountControlState()}>${renderAccountOptions("先在 02 添加来源")}</select></label>
          <label>导入采集 JSON<input name="jsonFile" type="file" accept="application/json,.json" required ${accountControlState()} /></label>
          <button class="secondary-action" type="submit" ${accountControlState()}>导入 JSON</button>
        </form>
        <form id="collector-form" class="collector-form collector-form--json">
          <label>归属来源<select name="accountId" required ${accountControlState()}>${renderAccountOptions("先在 02 添加来源")}</select></label>
          <label>粘贴页面文本<textarea name="rawText" required></textarea></label>
          <button class="secondary-action" type="submit" ${accountControlState()}>解析文本</button>
        </form>
      </details>
    </section>
  `;
}

function renderMethodologyStage() {
  return `
    <div class="stage-hero">
      <div>
        <p class="eyebrow">CONFIRMATION</p>
        <h2>方法论提示词，确认后进入二创</h2>
      </div>
      <button class="primary-action" data-action="analyze" type="button" ${accountControlState()}><span aria-hidden="true">></span> 从当前来源样本生成草稿</button>
    </div>
    <section class="panel panel--methodology">
      <div class="methodology-actions">
        <select id="analysis-account" ${accountControlState()}>${renderAccountOptions("选择来源生成方法论")}</select>
      </div>
      ${renderMethodologyList()}
      ${renderMethodologyEditor()}
      ${renderRemixGenerator()}
    </section>
    <section class="panel panel--router">
      ${renderPathHeader()}
    </section>
  `;
}

function renderPathHeader() {
  return `
    <div class="path-router">
      <button class="path-card ${activeStage === "graphic" ? "path-card--active" : ""}" data-action="select-stage" data-stage="graphic" type="button">
        <strong>生图的笔记</strong>
        <span>标题、正文、封面、配图。</span>
      </button>
      <button class="path-card ${activeStage === "video" ? "path-card--active" : ""}" data-action="select-stage" data-stage="video" type="button">
        <strong>生视频的笔记</strong>
        <span>口播素材、字幕、分镜、成品任务。</span>
      </button>
    </div>
  `;
}

function renderGraphicSection() {
  const graphicDraft = getDraft("graphic");
  const defaults = getPackageFormDefaults("graphic", workspace.graphicPackages);

  return `
        <section class="panel panel--graphic">
          <div class="panel__header">
            <p class="section-index">06</p>
            <div>
              <h2>图文发布包</h2>
              <p>选择产品和方法论，生成可人工发布的小红书图文包。</p>
            </div>
          </div>
          <form id="graphic-form" class="graphic-form" data-draft-key="graphic">
            <label>产品档案<select name="productId" required ${graphicControlState()}>${renderProductOptions("选择产品", defaults.productId)}</select></label>
            <label>方法论<select name="methodologyId" required ${graphicControlState()}>${renderMethodologyOptions("选择方法论", defaults.methodologyId)}</select></label>
            <label>发布目标<input name="goal" value="${escapeAttr(graphicDraft.goal)}" ${graphicControlState()} /></label>
            <button class="primary-action" type="submit" ${graphicControlState()}><span aria-hidden="true">+</span> 生成图文包</button>
          </form>
          ${renderGraphicPackages()}
        </section>
  `;
}

function renderVideoSections() {
  const videoMaterialDraft = getDraft("videoMaterial");
  const videoFinishedDraft = getDraft("videoFinished");
  const materialDefaults = getPackageFormDefaults("videoMaterial", workspace.videoMaterialPackages);
  const finishedDefaults = getVideoFinishedFormDefaults();

  return `
        <section class="panel panel--video">
          <div class="panel__header">
            <p class="section-index">06</p>
            <div>
              <h2>视频素材包</h2>
              <p>选择产品和方法论，生成口播稿、字幕、分镜和制作简报。</p>
            </div>
          </div>
          <form id="video-material-form" class="package-form" data-draft-key="videoMaterial">
            <label>产品档案<select name="productId" required ${graphicControlState()}>${renderProductOptions("选择产品", materialDefaults.productId)}</select></label>
            <label>方法论<select name="methodologyId" required ${graphicControlState()}>${renderMethodologyOptions("选择方法论", materialDefaults.methodologyId)}</select></label>
            <label>发布目标<input name="goal" value="${escapeAttr(videoMaterialDraft.goal)}" ${graphicControlState()} /></label>
            <button class="primary-action" type="submit" ${graphicControlState()}><span aria-hidden="true">+</span> 生成视频素材包</button>
          </form>
          ${renderVideoMaterialPackages()}
        </section>

        <section class="panel panel--video-finished">
          <div class="panel__header">
            <p class="section-index">07</p>
            <div>
              <h2>视频成品包</h2>
              <p>基于视频素材包生成数字人或背景视频任务，外部服务未接入时保留本地兜底下载。</p>
            </div>
          </div>
          <form id="video-finished-form" class="package-form" data-draft-key="videoFinished" novalidate>
            <label>视频素材包<select name="materialPackageId" ${videoFinishedControlState()}>${renderVideoMaterialOptions("选择视频素材包", finishedDefaults.materialPackageId)}</select></label>
            <label>视频方式<select name="mode" ${videoFinishedControlState()}>
              <option value="text-sync" ${finishedDefaults.mode === "text-sync" ? "selected" : ""}>全文同步文字视频</option>
              <option value="background" ${finishedDefaults.mode === "background" ? "selected" : ""}>风景/星空背景 + 口播</option>
              <option value="digital-human" ${finishedDefaults.mode === "digital-human" ? "selected" : ""}>数字人 + 口播</option>
            </select></label>
            <label>视频服务<input name="provider" value="${escapeAttr(finishedDefaults.provider)}" ${videoFinishedControlState()} /></label>
            <button class="primary-action" type="submit" ${videoFinishedControlState()}><span aria-hidden="true">+</span> 生成视频成品包</button>
          </form>
          ${renderVideoFinishedPackages()}
        </section>
  `;
}

function renderModelStatusBadge() {
  if (modelGatewayStatus.checking) {
    return "模型网关检查中";
  }

  return modelGatewayStatus.configured ? "模型网关已配置" : "模型网关未配置";
}

function renderImageStatusBadge() {
  if (imageGatewayStatus.checking) {
    return "生图模型检查中";
  }

  return imageGatewayStatus.configured ? "生图模型已配置" : "生图模型未配置";
}

function renderModelGatewayPanel() {
  const candidates = modelGatewayStatus.modelCandidates?.length ? modelGatewayStatus.modelCandidates.join(" / ") : "minimax2.8 / minimax2.7";
  const probe = modelGatewayStatus.lastProbe;
  const imageCandidates = imageGatewayStatus.modelCandidates?.length ? imageGatewayStatus.modelCandidates.join(" / ") : "image-01";

  return `
    <div class="model-gateway">
      <div class="gateway-row">
        <span>本地端口</span>
        <strong>/api/model/generate</strong>
      </div>
      <div class="gateway-row">
        <span>候选模型</span>
        <strong>${escapeHtml(candidates)}</strong>
      </div>
      <div class="gateway-row">
        <span>状态</span>
        <strong>${escapeHtml(renderModelStatusBadge())}</strong>
      </div>
      <div class="gateway-row">
        <span>生图模型</span>
        <strong>${escapeHtml(`${renderImageStatusBadge()} · ${imageCandidates}`)}</strong>
      </div>
      ${
        probe
          ? `<div class="gateway-result ${probe.ok ? "gateway-result--ok" : "gateway-result--error"}">${escapeHtml(
              probe.ok ? `${probe.model}：${probe.text}` : probe.error
            )}</div>`
          : ""
      }
      <button class="secondary-action" data-action="test-model-gateway" type="button">测试 minimax2.8 / 2.7</button>
    </div>
  `;
}

function bindEvents() {
  document.querySelector("#product-form")?.addEventListener("submit", handleProductSubmit);
  document.querySelector("#account-form")?.addEventListener("submit", handleAccountSubmit);
  document.querySelector("#sample-form")?.addEventListener("submit", handleSampleSubmit);
  document.querySelector("#auto-collect-form")?.addEventListener("submit", handleAutoCollectSubmit);
  document.querySelector("#collector-form")?.addEventListener("submit", handleCollectorSubmit);
  document.querySelector("#collector-json-form")?.addEventListener("submit", handleCollectorJsonImport);
  document.querySelector("#graphic-form")?.addEventListener("submit", handleGraphicSubmit);
  document.querySelector("#video-material-form")?.addEventListener("submit", handleVideoMaterialSubmit);
  document.querySelector("#video-finished-form")?.addEventListener("submit", handleVideoFinishedSubmit);
  document.querySelector("[data-action='analyze']")?.addEventListener("click", handleAnalyze);
  document.querySelector("[data-action='reset']")?.addEventListener("click", handleReset);
  document.querySelector("[data-action='test-model-gateway']")?.addEventListener("click", handleModelGatewayTest);
  document.querySelector("[data-action='load-product-history']")?.addEventListener("change", handleLoadProductHistory);
  document.querySelector("[data-action='new-product']")?.addEventListener("click", handleNewProduct);
  document.querySelector("[data-action='upload-product-image']")?.addEventListener("change", handleProductImageUpload);
  document.querySelector("[data-action='load-account-history']")?.addEventListener("change", handleLoadAccountHistory);
  document.querySelectorAll("[data-action='select-stage']").forEach((button) => button.addEventListener("click", handleSelectStage));
  document.querySelectorAll("[data-action='select-path']").forEach((button) => button.addEventListener("click", handleSelectPath));
  document.querySelectorAll("form[data-draft-key]").forEach((form) => {
    form.addEventListener("input", handleDraftInput);
    form.addEventListener("change", handleDraftInput);
  });
  document.querySelectorAll("[data-action='copy-package']").forEach((button) => button.addEventListener("click", handleCopyPackage));
  document.querySelectorAll("[data-action='copy-image-prompt']").forEach((button) => button.addEventListener("click", handleCopyImagePrompt));
  document.querySelectorAll("[data-action='regenerate-cover']").forEach((button) => button.addEventListener("click", handleRegenerateCoverImage));
  document.querySelectorAll("[data-action='download-svg']").forEach((button) => button.addEventListener("click", handleDownloadSvg));
  document.querySelectorAll("[data-action='download-video-file']").forEach((button) => button.addEventListener("click", handleDownloadVideoFile));
  document.querySelectorAll("[data-action='download-video-bundle']").forEach((button) => button.addEventListener("click", handleDownloadVideoBundle));
  document.querySelectorAll("[data-action='render-text-video']").forEach((button) => button.addEventListener("click", handleRenderTextVideo));
  document.querySelector("#methodology-select")?.addEventListener("change", (event) => {
    selectedMethodologyId = event.target.value;
    render();
  });
  document.querySelector("#methodology-editor")?.addEventListener("submit", handleMethodologySave);
  document.querySelector("#remix-generator-form")?.addEventListener("submit", handleRemixGeneratorSubmit);
}

async function handleGraphicSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("graphic", formToDraft(event.currentTarget));
  const product = workspace.products.find((item) => item.id === text(form, "productId"));
  const methodology = workspace.methodologies.find((item) => item.id === text(form, "methodologyId"));

  if (!product || !methodology) {
    showToast("请先选择产品和方法论", "error");
    return;
  }

  try {
    await refreshGenerationGatewayStatus();
    const localPackage = createGraphicPackage({
      product,
      methodologies: [methodology],
      platform: "xiaohongshu",
      goal: text(form, "goal")
    });
    const modelPackage = await attachModelDraft({
      task: "graphic-note",
      product,
      methodology,
      localPackage
    });
    const graphicPackage = await attachGeneratedCoverImage({
      product,
      methodology,
      graphicPackage: modelPackage,
      promptOverride: modelPackage.imagePrompt ?? ""
    });

    commit(addGraphicPackage(workspace, graphicPackage));
    showToast("图文发布包已生成", "info");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleVideoMaterialSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("videoMaterial", formToDraft(event.currentTarget));
  const product = workspace.products.find((item) => item.id === text(form, "productId"));
  const methodology = workspace.methodologies.find((item) => item.id === text(form, "methodologyId"));

  if (!product || !methodology) {
    showToast("请先选择产品和方法论", "error");
    return;
  }

  try {
    await refreshModelGatewayStatus();
    const localPackage = createVideoMaterialPackage({
      product,
      methodologies: [methodology],
      platform: "xiaohongshu",
      goal: text(form, "goal")
    });
    const videoMaterialPackage = await attachModelDraft({
      task: "video-material-note",
      product,
      methodology,
      localPackage
    });

    commit(addVideoMaterialPackage(workspace, videoMaterialPackage));
    showToast("视频素材包已生成", "info");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function handleVideoFinishedSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("videoFinished", formToDraft(event.currentTarget));
  const materialPackageId = text(form, "materialPackageId") || getLatestVideoMaterialPackage()?.id || "";
  const materialPackage = workspace.videoMaterialPackages.find((item) => item.id === materialPackageId);

  if (!materialPackage) {
    showToast("请先选择视频素材包", "error");
    return;
  }

  try {
    const videoFinishedPackage = createVideoFinishedPackage({
      materialPackage,
      mode: text(form, "mode"),
      provider: text(form, "provider") || (text(form, "mode") === "text-sync" ? "local-text-renderer" : "local-fallback")
    });

    commit(addVideoFinishedPackage(workspace, videoFinishedPackage));
    showToast("视频成品包已生成", "info");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleRenderTextVideo(event) {
  const button = event.currentTarget;
  const packageId = button.dataset.packageId;
  const videoPackage = workspace.videoFinishedPackages.find((item) => item.id === packageId);
  const textVideoSpec = textVideoSpecForPackage(videoPackage);

  if (!textVideoSpec) {
    showToast("当前成品包没有全文同步文字视频规格", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "生成中";
  setVideoRenderProgress(packageId, {
    active: true,
    percent: 3,
    label: "生成语音轨",
    detail: "正在用 MiniMax 生成口播音频，不会从网页播放声音。"
  });

  try {
    const tts = await requestTextVideoTts(videoPackage);
    setVideoRenderProgress(packageId, {
      active: true,
      percent: 12,
      label: "合成画面",
      detail: `${tts.audio.provider === "minimax-speech" ? "MiniMax 情绪语音已生成" : "本机兜底语音已生成"}，正在合成视频并优先输出 MP4。`
    });
    const blob = await renderTextSyncVideoBlob(textVideoSpec, tts.audio.src, ({ elapsedMs, totalDurationMs }) => {
      const ratio = totalDurationMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalDurationMs)) : 0;
      const percent = Math.min(92, Math.round(12 + ratio * 80));
      setVideoRenderProgress(packageId, {
        active: true,
        percent,
        label: "合成画面",
        detail: `已处理 ${Math.min(Math.ceil(elapsedMs / 1000), Math.ceil(totalDurationMs / 1000))} / ${Math.ceil(totalDurationMs / 1000)} 秒`
      });
      button.textContent = `生成中 ${percent}%`;
    });
    setVideoRenderProgress(packageId, {
      active: true,
      percent: 94,
      label: "转换 MP4",
      detail: "视频画面已录制完成，正在转成 MP4。"
    });
    const mp4Result = await createMp4Download(blob, videoPackage.title);
    const downloadUrl = createObjectDownloadUrl(mp4Result.blob);
    setVideoRenderProgress(packageId, {
      active: true,
      complete: true,
      percent: 100,
      label: "准备下载",
      detail: mp4Result.converted
        ? "MP4 视频文件已生成。如果浏览器没有自动下载，请点击下方按钮。"
        : `${mp4Result.warning} 已保留 WebM 下载。`,
      downloadUrl,
      filename: mp4Result.filename
    });
    triggerBrowserDownload(mp4Result.filename, downloadUrl);
    showToast("全文同步文字视频已生成", "info");
  } catch (error) {
    setVideoRenderProgress(packageId, {
      active: true,
      error: true,
      percent: 100,
      label: "生成失败",
      detail: error.message,
      clearDownload: true
    });
    showToast(`视频生成失败：${error.message}`, "error");
  } finally {
    button.disabled = false;
    button.textContent = "生成并下载视频 MP4";
  }
}

async function handleAutoCollectSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("autoCollect", formToDraft(event.currentTarget));
  const source = resolveCollectionSource(form);

  if (!source.ok) {
    showToast(source.error, "error");
    return;
  }

  automationState = { status: "running", message: collectionRunningMessage(source) };
  render();

  try {
    const result = await requestAutoCollection(source.account.platform, {
      profileUrl: source.url,
      sourceType: source.sourceType,
      keyword: source.account.handle,
      limit: number(form, "limit") || 10
    });
    const normalized = normalizeXhsAutoImportSamples(result.payload, source.account, { makeId });

    if (normalized.samples.length === 0) {
      automationState = { status: "blocked", message: normalized.warnings[0] ?? collectionEmptyMessage(source) };
      render();
      showToast(automationState.message, "error");
      return;
    }

    const withSamples = addContentSamples(workspace, normalized.samples);
    const accountSamples = withSamples.samples.filter((sample) => sample.accountId === source.account.id);
    const selection = selectSamplesForSource(source.account, accountSamples);

    if (selection.selected.length === 0) {
      automationState = {
        status: "blocked",
        message: source.sourceType === "keyword" ? "关键词近 3 个月没有可用样本" : "该账号没有可用样本"
      };
      commit(withSamples);
      showToast(automationState.message, "error");
      return;
    }

    const localMethodology = draftMethodologyFromSamples({
      layer: source.sourceType,
      platform: source.account.platform,
      title: methodologyTitleForSource(source.account),
      selectedSamples: selection.selected
    });
    const methodology = await enhanceMethodologyWithModel({
      account: source.account,
      selectedSamples: selection.selected,
      localMethodology
    });

    selectedMethodologyId = methodology.id;
    activeStage = "methodology";
    globalThis.location.hash = "#methodology";
    automationState = {
      status: "done",
      message:
        source.sourceType === "keyword"
          ? `关键词近 3 个月筛出 ${selection.selected.length} 条，已按播放量优先生成草稿`
          : `${platformLabel(source.account.platform)}账号全量样本 ${selection.selected.length} 条，方法论待确认`
    };
    commit(addMethodology(withSamples, methodology));
    showToast("自动采集完成，方法论草稿已生成", "info");
  } catch (error) {
    automationState = { status: "error", message: error.message };
    render();
    showToast(`自动采集失败：${error.message}`, "error");
  }
}

async function attachModelDraft({ task, product, methodology, localPackage }) {
  if (!modelGatewayStatus.configured) {
    return {
      ...localPackage,
      modelDraft: {
        status: "local-fallback",
        model: "",
        text: "模型网关未配置，本次使用本地模板兜底生成。"
      }
    };
  }

  try {
    const result = await requestModelGeneration({
      task,
      preferredModels: ["minimax2.8", "minimax2.7"],
      prompt: buildModelPrompt({ task, product, methodology, localPackage })
    });
    const modelEnhancedPackage =
      task === "graphic-note"
        ? applyGraphicModelDraft(localPackage, {
            product,
            methodology,
            modelText: result.text,
            model: result.model
          })
        : task === "video-material-note"
          ? applyVideoMaterialModelDraft(localPackage, {
              product,
              modelText: result.text,
              model: result.model
            })
        : localPackage;

    return {
      ...modelEnhancedPackage,
      modelDraft: {
        status: "ok",
        model: result.model,
        text: result.text
      }
    };
  } catch (error) {
    return {
      ...localPackage,
      modelDraft: {
        status: "error-fallback",
        model: "",
        text: `模型网关调用失败，已保留本地模板兜底。原因：${error.message}`
      }
    };
  }
}

async function enhanceMethodologyWithModel({ account, selectedSamples, localMethodology }) {
  if (!modelGatewayStatus.configured) {
    return {
      ...localMethodology,
      modelDraft: {
        status: "local-fallback",
        model: "",
        text: "模型网关未配置，本次使用本地规则拆解方法论。"
      }
    };
  }

  try {
    const result = await requestModelGeneration({
      task: "methodology-remix",
      preferredModels: ["minimax2.8", "minimax2.7"],
      maxTokens: 2400,
      prompt: buildMethodologyModelPrompt({ account, selectedSamples, localMethodology })
    });
    const modelMethodology = createMethodologyVersionFromModel(localMethodology, result.text);

    if (!modelMethodology) {
      throw new Error("模型未返回可解析的方法论 JSON");
    }

    return {
      ...modelMethodology,
      modelDraft: {
        status: "ok",
        model: result.model,
        text: result.text
      }
    };
  } catch (error) {
    return {
      ...localMethodology,
      modelDraft: {
        status: "error-fallback",
        model: "",
        text: `模型方法论拆解失败，已保留本地规则兜底。原因：${error.message}`
      }
    };
  }
}

async function attachGeneratedCoverImage({ product, methodology, graphicPackage, promptOverride = "" }) {
  const prompt = promptOverride.trim() || buildGraphicImagePrompt({ product, methodology, graphicPackage });

  if (!imageGatewayStatus.configured) {
    return {
      ...graphicPackage,
      imageGeneration: {
        status: "local-fallback",
        model: "",
        text: "生图模型未配置，本次仅使用本地 SVG 视觉模板。",
        prompt
      }
    };
  }

  try {
    const result = await requestImageGeneration({
      packageId: graphicPackage.id,
      assetId: "cover",
      model: "image-01",
      aspectRatio: "3:4",
      n: 1,
      prompt
    });
    const image = result.images?.[0];

    if (!image?.src && !image?.url) {
      throw new Error("MiniMax 未返回可用图片地址");
    }

    return applyGeneratedCoverImage(graphicPackage, {
      imageSrc: image.src ?? image.url,
      imageFilename: image.filename ?? "",
      prompt,
      model: result.model
    });
  } catch (error) {
    return {
      ...graphicPackage,
      imageGeneration: {
        status: "error-fallback",
        model: "image-01",
        text: `MiniMax 生图失败，已保留本地 SVG 兜底。原因：${error.message}`,
        prompt
      }
    };
  }
}

function buildGraphicImagePrompt({ product, methodology, graphicPackage }) {
  const version = methodology ? latestVersion(methodology) : null;
  const keywords = version?.keywords?.slice(0, 4).join("、") || "睡前仪式、安静卧室";
  const sellingPoint = product.standard.sellingPoints[0] ?? "简单有效";
  const productImage = product.standard.images?.[0] ?? "";

  return [
    "生成一张小红书竖版封面底图，主题是个人睡眠护理内容，不要做成硬广。",
    `产品是「${product.standard.name}」，画面中可以出现紫色精油贴包装、小袋装贴片或抽象化的同类产品静物。参考产品图片名：${productImage || "无" }。`,
    `场景是清爽的卧室床头，带一点轻实验室感：雾白床品、浅鼠尾草绿色墙面、磨砂亚克力托盘、柔和自然光，一点淡青色和淡紫色反光，关键词：${keywords}。`,
    `画面情绪：干净、克制、真实、温柔、有高级感，但不要像商业海报强推销。核心卖点只作为气质参考：${sellingPoint}。`,
    "构图要求：3:4 竖版，产品放在中上部或中部偏右，下方三分之一保留干净留白，方便后续叠加中文标题和标签。",
    "包装要求：包装表面尽量保持空白或只有简单月亮/线条图形，不要生成可读文字，不要伪造品牌字母，不要出现乱码。",
    "风格要求：真实摄影质感，高级生活方式静物，柔和阴影，浅景深，画面明亮但不刺眼，质感像自然光产品摄影。",
    "避免：任何可读文字、医疗承诺、治疗暗示、前后对比、夸张功效、畸形手、杂乱包装、水印、假 logo、乱码、卡通风、暗黑赛博风。"
  ].join(" ");
}

function handleSelectPath(event) {
  const nextPath = event.currentTarget.dataset.path === "video" ? "video" : "graphic";
  activeStage = nextPath;
  contentPath = nextPath;
  globalThis.location.hash = `#${nextPath}`;
  render();
}

function handleSelectStage(event) {
  activeStage = normalizeStage(event.currentTarget.dataset.stage);
  contentPath = activeStage === "video" ? "video" : "graphic";
  persistDraft("ui", {
    activeStage,
    contentPath,
    selectedProductHistoryId,
    selectedAccountHistoryId
  });
  globalThis.location.hash = `#${activeStage}`;
  render();
}

function handleLoadProductHistory(event) {
  selectedProductHistoryId = event.currentTarget.value;
  const product = workspace.products.find((item) => item.id === selectedProductHistoryId);

  persistDraft("ui", { selectedProductHistoryId });
  if (product) {
    persistDraft("product", productToDraft(product));
  }
  render();
}

function handleNewProduct() {
  selectedProductHistoryId = "";
  persistDraft("ui", { selectedProductHistoryId });
  persistDraft("product", { ...defaultDrafts.product });
  showToast("已切换为默认产品字段", "info");
  render();
}

async function handleProductImageUpload(event) {
  const input = event.currentTarget;
  const files = [...(input.files ?? [])];

  if (files.length === 0) {
    return;
  }

  if (files.some((file) => !file.type.startsWith("image/"))) {
    showToast("请选择图片文件", "error");
    input.value = "";
    return;
  }

  try {
    const uploadedAssets = await Promise.all(files.map(readImageFileAsset));
    const form = input.closest("form");
    const existingAssets = parseImageAssets(form.querySelector("[name='imageAssets']").value);
    const imageAssets = uniqueImageAssets([...existingAssets, ...uploadedAssets]);
    const imageNames = imageAssets.map((asset) => asset.name).join(", ");
    const firstAsset = imageAssets[0] ?? { data: "", mime: "", name: "" };

    form.querySelector("[name='images']").value = imageNames;
    form.querySelector("[name='imageAssets']").value = JSON.stringify(imageAssets);
    form.querySelector("[name='imageData']").value = firstAsset.data;
    form.querySelector("[name='imageMime']").value = firstAsset.mime;
    form.querySelector("[name='imageFileName']").value = firstAsset.name;
    persistDraft("product", formToDraft(form));
    showToast(`已载入 ${files.length} 张图片，保存后写入产品档案`, "info");
    render();
  } catch (error) {
    showToast(`图片读取失败：${error.message}`, "error");
  } finally {
    input.value = "";
  }
}

function handleLoadAccountHistory(event) {
  selectedAccountHistoryId = event.currentTarget.value;
  const account = workspace.accounts.find((item) => item.id === selectedAccountHistoryId);

  persistDraft("ui", { selectedAccountHistoryId });
  if (account) {
    persistDraft("account", accountToDraft(account));
  }
  render();
}

function handleDraftInput(event) {
  const form = event.currentTarget;
  persistDraft(form.dataset.draftKey, formToDraft(form));
}

async function handleModelGatewayTest() {
  const button = document.querySelector("[data-action='test-model-gateway']");

  if (button) {
    button.disabled = true;
  }

  try {
    const result = await requestModelGeneration({
      task: "connection-test",
      preferredModels: ["minimax2.8", "minimax2.7"],
      maxTokens: 80,
      prompt: "请只回复：模型网关连接成功。"
    });
    modelGatewayStatus = {
      ...modelGatewayStatus,
      configured: true,
      lastProbe: {
        ok: true,
        model: result.model,
        text: result.text
      }
    };
    showToast(`模型网关可用：${result.model}`, "info");
  } catch (error) {
    modelGatewayStatus = {
      ...modelGatewayStatus,
      lastProbe: {
        ok: false,
        error: error.message
      }
    };
    showToast(`模型测试失败：${error.message}`, "error");
  } finally {
    render();
  }
}

async function handleCopyPackage(event) {
  const graphicPackage = workspace.graphicPackages.find((item) => item.id === event.currentTarget.dataset.packageId);

  if (!graphicPackage) {
    showToast("没有找到图文包", "error");
    return;
  }

  try {
    await navigator.clipboard.writeText(graphicPackage.copyText);
    showToast("已复制发布文案", "info");
  } catch {
    showToast("复制失败，请手动选择文本", "error");
  }
}

async function handleCopyImagePrompt(event) {
  const prompt = event.currentTarget.closest(".graphic-package")?.querySelector("[data-field='image-prompt']")?.value ?? "";

  if (!prompt.trim()) {
    showToast("这条图文包还没有可复制的生图 Prompt", "error");
    return;
  }

  try {
    await navigator.clipboard.writeText(prompt);
    showToast("已复制生图 Prompt", "info");
  } catch {
    showToast("复制失败，请手动选择 Prompt", "error");
  }
}

async function handleRegenerateCoverImage(event) {
  const button = event.currentTarget;
  const graphicPackage = workspace.graphicPackages.find((item) => item.id === button.dataset.packageId);
  const product = workspace.products.find((item) => item.id === graphicPackage?.productProfileId);
  const methodologyId = graphicPackage?.methodologyCitations?.[0]?.methodologyId ?? "";
  const methodology = workspace.methodologies.find((item) => item.id === methodologyId);
  const prompt = button.closest(".graphic-package")?.querySelector("[data-field='image-prompt']")?.value?.trim() ?? "";

  if (!graphicPackage || !product) {
    showToast("没有找到图文包或产品档案", "error");
    return;
  }

  if (!prompt) {
    showToast("请先填写生图 Prompt", "error");
    return;
  }

  button.disabled = true;
  button.textContent = "生图中...";

  try {
    await refreshImageGatewayStatus();
    const updatedPackage = await attachGeneratedCoverImage({
      product,
      methodology,
      graphicPackage,
      promptOverride: prompt
    });

    commit(addGraphicPackage(workspace, updatedPackage));
    showToast(updatedPackage.imageGeneration?.status === "ok" ? "封面已重新生成" : "生图失败，已保留兜底封面", updatedPackage.imageGeneration?.status === "ok" ? "info" : "error");
  } catch (error) {
    showToast(`重新生图失败：${error.message}`, "error");
  } finally {
    button.disabled = false;
    button.textContent = "重新生图";
  }
}

function handleDownloadSvg(event) {
  const graphicPackage = workspace.graphicPackages.find((item) => item.id === event.currentTarget.dataset.packageId);
  const asset = findGraphicAsset(graphicPackage, event.currentTarget.dataset.assetId);

  if (!asset) {
    showToast("没有找到图片素材", "error");
    return;
  }

  const blob = new Blob([asset.svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = asset.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function handleDownloadVideoFile(event) {
  const file = findVideoFile(event.currentTarget.dataset.packageType, event.currentTarget.dataset.packageId, event.currentTarget.dataset.fileId);

  if (!file) {
    showToast("没有找到下载文件", "error");
    return;
  }

  downloadTextFile(file.filename, file.content, file.mime);
}

function handleDownloadVideoBundle(event) {
  const packageType = event.currentTarget.dataset.packageType;
  const videoPackage = findVideoPackage(packageType, event.currentTarget.dataset.packageId);
  const files = videoFilesForPackage(packageType, videoPackage);

  if (!videoPackage || files.length === 0) {
    showToast("没有找到可打包的素材文件", "error");
    return;
  }

  const bundleFiles = [
    {
      filename: "README-先看这里.txt",
      content: buildVideoBundleReadme(videoPackage, packageType)
    },
    ...files.map((file) => ({
      filename: localizedVideoFilename(file),
      content: file.content
    }))
  ];
  const blob = createZipBlob(bundleFiles);

  downloadBlob(`${safeDownloadName(videoPackage.title)}-素材总包.zip`, blob, "application/zip");
  showToast("素材总包已生成", "info");
}

async function requestTextVideoTts(videoPackage) {
  const script = scriptTextForVideoPackage(videoPackage);
  const response = await fetch("/api/video/tts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      packageId: videoPackage.id,
      script,
      model: "speech-2.8-hd",
      voiceId: "Chinese (Mandarin)_Warm_Girl",
      speed: 0.88,
      pitch: -1,
      volume: 1,
      voice: "Ting-Ting",
      rate: 185
    })
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error ?? "TTS 生成失败");
  }

  return payload;
}

async function renderTextSyncVideoBlob(spec, audioSrc, onProgress = () => {}) {
  const canvas = document.createElement("canvas");
  canvas.width = spec.width || 1080;
  canvas.height = spec.height || 1920;
  const context = canvas.getContext("2d");
  const canvasStream = canvas.captureStream(spec.fps || 30);
  const audioCapture = await createSilentAudioCapture(audioSrc);
  const stream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioCapture.stream.getAudioTracks()
  ]);
  const mimeType = pickRecorderMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];

  recorder.addEventListener("dataavailable", (event) => {
    if (event.data?.size) {
      chunks.push(event.data);
    }
  });
  const stopped = new Promise((resolve) => recorder.addEventListener("stop", resolve, { once: true }));
  const targetDurationMs = resolveRenderDurationMs(spec, audioCapture.audio.duration);
  const scaledSpec = scaleSpecToAudio(spec, targetDurationMs);
  let lastProgressAt = 0;
  const frameDelayMs = Math.max(24, Math.round(1000 / (spec.fps || 30)));

  recorder.start(250);
  await audioCapture.start();
  const startedAt = performance.now();

  while (performance.now() - startedAt < scaledSpec.totalDurationMs + 250) {
    const elapsed = performance.now() - startedAt;
    drawTextVideoFrame(context, scaledSpec, elapsed);

    if (elapsed - lastProgressAt > 220 || elapsed >= scaledSpec.totalDurationMs) {
      lastProgressAt = elapsed;
      onProgress({
        elapsedMs: Math.min(elapsed, scaledSpec.totalDurationMs),
        totalDurationMs: scaledSpec.totalDurationMs
      });
    }

    await wait(frameDelayMs);
  }

  drawTextVideoFrame(context, scaledSpec, scaledSpec.totalDurationMs);
  onProgress({
    elapsedMs: scaledSpec.totalDurationMs,
    totalDurationMs: scaledSpec.totalDurationMs
  });

  await audioCapture.stop();
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());

  return new Blob(chunks, { type: recorder.mimeType || "video/webm" });
}

async function createMp4Download(blob, title) {
  const baseName = safeDownloadName(title);

  if (blob.type.includes("mp4")) {
    return {
      blob,
      filename: `${baseName}.mp4`,
      converted: true
    };
  }

  const response = await fetch(`/api/video/convert-mp4?filename=${encodeURIComponent(baseName)}`, {
    method: "POST",
    headers: {
      "content-type": blob.type || "video/webm"
    },
    body: blob
  });

  if (response.ok) {
    return {
      blob: await response.blob(),
      filename: `${baseName}.mp4`,
      converted: true
    };
  }

  const payload = await response.json().catch(() => null);

  return {
    blob,
    filename: `${baseName}.webm`,
    converted: false,
    warning: payload?.error ?? "当前浏览器或本机环境暂时无法生成 MP4。"
  };
}

function resolveRenderDurationMs(spec, audioDurationSeconds) {
  const specDurationMs = Math.max(1000, spec.totalDurationMs || 1000);
  const audioDurationMs = Number.isFinite(audioDurationSeconds) ? audioDurationSeconds * 1000 : 0;
  const maxReasonableAudioMs = Math.max(90_000, specDurationMs * 2.2);

  if (audioDurationMs >= 500 && audioDurationMs <= maxReasonableAudioMs) {
    return audioDurationMs;
  }

  return specDurationMs;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createSilentAudioCapture(audioSrc) {
  const audio = new Audio(audioSrc);
  audio.crossOrigin = "anonymous";
  audio.preload = "auto";
  await waitForMediaReady(audio);

  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;

  if (AudioContextConstructor) {
    const audioContext = new AudioContextConstructor();
    const source = audioContext.createMediaElementSource(audio);
    const destination = audioContext.createMediaStreamDestination();
    source.connect(destination);

    return {
      audio,
      stream: destination.stream,
      start: async () => {
        if (audioContext.state === "suspended") {
          await audioContext.resume();
        }

        await audio.play();
      },
      stop: async () => {
        audio.pause();
        source.disconnect();

        if (audioContext.state !== "closed") {
          await audioContext.close();
        }
      }
    };
  }

  audio.muted = true;
  audio.volume = 0;
  const stream = typeof audio.captureStream === "function" ? audio.captureStream() : new MediaStream();

  return {
    audio,
    stream,
    start: () => audio.play(),
    stop: () => {
      audio.pause();
      return Promise.resolve();
    }
  };
}

function waitForMediaReady(audio) {
  return new Promise((resolve, reject) => {
    if (audio.readyState >= 1) {
      resolve();
      return;
    }

    audio.addEventListener("loadedmetadata", resolve, { once: true });
    audio.addEventListener("error", () => reject(new Error("音频加载失败")), { once: true });
  });
}

function pickRecorderMimeType() {
  return [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm"
  ].find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function scaleSpecToAudio(spec, targetDurationMs) {
  const duration = Math.max(1000, targetDurationMs || spec.totalDurationMs || 1000);
  const original = Math.max(1, spec.totalDurationMs || duration);
  const scale = duration / original;
  let cursor = 0;
  const segments = spec.segments.map((segment) => {
    const durationMs = Math.max(1000, Math.round(segment.durationMs * scale));
    const next = { ...segment, startMs: cursor, durationMs };
    cursor += durationMs;
    return next;
  });

  return {
    ...spec,
    totalDurationMs: cursor,
    segments
  };
}

function drawTextVideoFrame(context, spec, elapsedMs) {
  const width = context.canvas.width;
  const height = context.canvas.height;
  const segment =
    spec.segments.find((item) => elapsedMs >= item.startMs && elapsedMs < item.startMs + item.durationMs) ??
    spec.segments[spec.segments.length - 1];
  const progress = Math.min(1, Math.max(0, (elapsedMs - segment.startMs) / segment.durationMs));
  const palette = textVideoPalette(spec.preset);

  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "rgba(255,255,255,0.08)";
  context.fillRect(64, 64, width - 128, height - 128);
  context.fillStyle = palette.muted;
  context.font = "700 34px Arial, sans-serif";
  context.fillText(`FULL TEXT ${String(segment.index).padStart(2, "0")}/${String(spec.segments.length).padStart(2, "0")}`, 86, 126);

  const punch = segment.animation === "punch-in" ? 1 + Math.sin(Math.min(progress, 0.3) / 0.3 * Math.PI) * 0.08 : 1;
  const x = width / 2;
  const y = height / 2 - segment.lines.length * 56;
  const fontSize = segment.layout === "vertical" ? 78 : segment.lines.length > 4 ? 72 : 88;

  context.save();
  context.translate(x, y);
  context.scale(punch, punch);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `900 ${fontSize}px "Arial", "PingFang SC", sans-serif`;

  if (segment.layout === "vertical") {
    drawVerticalLines(context, segment, palette, fontSize);
  } else {
    segment.lines.forEach((line, index) => {
      drawHighlightedLine(context, line, segment.emphasis, palette, 0, index * (fontSize + 26));
    });
  }

  context.restore();
  context.fillStyle = palette.accent;
  context.fillRect(86, height - 142, Math.max(8, (width - 172) * progress), 10);
}

function drawVerticalLines(context, segment, palette, fontSize) {
  const chars = [...segment.text];
  const gap = fontSize * 0.9;
  const startY = -((chars.length - 1) * gap) / 2;

  chars.forEach((char, index) => {
    context.fillStyle = segment.emphasis.includes(char) ? palette.accent : palette.fg;
    context.fillText(char, 0, startY + index * gap);
  });
}

function drawHighlightedLine(context, line, emphasis, palette, x, y) {
  if (!emphasis || !line.includes(emphasis)) {
    context.fillStyle = palette.fg;
    context.fillText(line, x, y);
    return;
  }

  const before = line.slice(0, line.indexOf(emphasis));
  const after = line.slice(line.indexOf(emphasis) + emphasis.length);
  const beforeWidth = context.measureText(before).width;
  const emphasisWidth = context.measureText(emphasis).width;
  const totalWidth = context.measureText(line).width;
  const startX = x - totalWidth / 2;

  context.textAlign = "left";
  context.fillStyle = palette.fg;
  context.fillText(before, startX, y);
  context.fillStyle = palette.accent;
  context.fillText(emphasis, startX + beforeWidth, y);
  context.fillStyle = palette.fg;
  context.fillText(after, startX + beforeWidth + emphasisWidth, y);
  context.textAlign = "center";
}

function textVideoPalette(preset) {
  if (preset === "light-knowledge") {
    return { bg: "#f8f4ec", fg: "#171512", accent: "#c62828", muted: "#5f5a50" };
  }

  return { bg: "#060606", fg: "#f7f4ef", accent: "#ff2b2b", muted: "#b9b2a7" };
}

async function handleCollectorJsonImport(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const accountId = text(form, "accountId");
  const account = workspace.accounts.find((item) => item.id === accountId);
  const file = form.get("jsonFile");

  if (!account) {
    showToast("请先选择账号", "error");
    return;
  }

  if (!(file instanceof File)) {
    showToast("请选择采集 JSON 文件", "error");
    return;
  }

  try {
    const payload = JSON.parse(await file.text());
    const result = normalizeXhsAutoImportSamples(payload, account, { makeId });

    if (result.samples.length === 0) {
      showToast(result.warnings[0] ?? "JSON 中没有可导入样本", "error");
      return;
    }

    commit(addContentSamples(workspace, result.samples));
    showToast(`已导入自动采集样本 ${result.samples.length} 条`, "info");
  } catch (error) {
    showToast(`导入失败：${error.message}`, "error");
  }
}

function handleCollectorSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const accountId = text(form, "accountId");
  const account = workspace.accounts.find((item) => item.id === accountId);

  if (!account) {
    showToast("请先选择账号", "error");
    return;
  }

  const result = parseXiaohongshuClipboard({
    rawText: text(form, "rawText"),
    accountId,
    platform: account.platform,
    fallbackYear: new Date().getFullYear()
  });

  if (result.samples.length === 0) {
    showToast(result.warnings[0] ?? "没有解析到可导入样本", "error");
    return;
  }

  commit(addContentSamples(workspace, result.samples));

  if (result.warnings.length > 0) {
    showToast(`已导入 ${result.samples.length} 条，${result.warnings.length} 条提示待检查`, "info");
  } else {
    showToast(`已导入 ${result.samples.length} 条样本`, "info");
  }
}

function handleProductSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);

  try {
    persistDraft("product", formToDraft(event.currentTarget));
    const existing = workspace.products.find((item) => item.id === selectedProductHistoryId);
    const product = createProductProfile({
      name: text(form, "name"),
      images: list(form, "images"),
      imageAssets: parseImageAssets(text(form, "imageAssets")),
      imageData: text(form, "imageData"),
      imageMime: text(form, "imageMime"),
      imageFileName: text(form, "imageFileName"),
      usage: text(form, "usage"),
      coreEffect: text(form, "coreEffect"),
      targetAudience: text(form, "targetAudience"),
      sellingPoints: list(form, "sellingPoints"),
      priceSpec: text(form, "priceSpec"),
      cautions: text(form, "cautions"),
      forbiddenClaims: list(form, "forbiddenClaims"),
      tonePreference: text(form, "tonePreference")
    });

    commit(
      addProductProfile(workspace, {
        ...product,
        id: existing?.id ?? product.id,
        createdAt: existing?.createdAt ?? product.createdAt
      })
    );
  } catch (error) {
    showToast(error.message, "error");
  }
}

function handleAccountSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("account", formToDraft(event.currentTarget));
  const existing = workspace.accounts.find((item) => item.id === selectedAccountHistoryId);
  const platform = text(form, "platform");
  const sourceType = text(form, "sourceType") === "keyword" ? "keyword" : "account";
  const handle = text(form, "handle");
  const enteredUrl = text(form, "url");

  if (!handle) {
    showToast("账号名称不能为空", "error");
    return;
  }

  const resolvedUrl = isDouyinPlatform(platform) && sourceType === "keyword" && !enteredUrl ? buildDouyinSearchUrl(handle) : enteredUrl;
  const account = {
    id: existing?.id ?? makeId("account"),
    sourceType,
    platform,
    handle,
    url: resolvedUrl,
    createdAt: existing?.createdAt ?? new Date().toISOString()
  };

  if (!account.url) {
    showToast(account.sourceType === "keyword" ? "关键词网址不能为空" : "主页链接不能为空", "error");
    return;
  }

  commit(addBenchmarkAccount(workspace, account));
}

function handleSampleSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("sample", formToDraft(event.currentTarget));
  const accountId = text(form, "accountId");
  const account = workspace.accounts.find((item) => item.id === accountId);

  if (!account) {
    showToast("请先添加对标账号", "error");
    return;
  }

  const sample = {
    id: makeId("sample"),
    platform: account.platform,
    accountId,
    title: text(form, "title"),
    body: text(form, "body"),
    publishedAt: `${text(form, "publishedAt")}T12:00:00+08:00`,
    source: "manual-verified",
    metrics: {
      likes: number(form, "likes"),
      comments: number(form, "comments"),
      saves: number(form, "saves"),
      shares: number(form, "shares"),
      views: number(form, "views")
    },
    assets: [],
    tags: list(form, "tags")
  };

  commit(addContentSamples(workspace, [sample]));
}

async function handleAnalyze() {
  const accountId = document.querySelector("#analysis-account")?.value;
  const account = workspace.accounts.find((item) => item.id === accountId);

  if (!account) {
    showToast("请选择账号", "error");
    return;
  }

  const accountSamples = workspace.samples.filter((sample) => sample.accountId === accountId);

  if (accountSamples.length === 0) {
    showToast("该账号还没有样本", "error");
    return;
  }

  const selection = selectSamplesForSource(account, accountSamples);

  if (selection.selected.length === 0) {
    showToast(account.sourceType === "keyword" ? "关键词近 3 个月没有可用样本" : "该账号没有可用样本", "error");
    return;
  }

  const localMethodology = draftMethodologyFromSamples({
    layer: sourceTypeOf(account),
    platform: account.platform,
    title: methodologyTitleForSource(account),
    selectedSamples: selection.selected
  });
  const methodology = await enhanceMethodologyWithModel({
    account,
    selectedSamples: selection.selected,
    localMethodology
  });

  selectedMethodologyId = methodology.id;
  commit(addMethodology(workspace, methodology));
}

function resolveCollectionSource(form) {
  const selectedId = text(form, "accountId") || workspace.accounts[0]?.id;
  const account = workspace.accounts.find((item) => item.id === selectedId);

  if (!account) {
    return { ok: false, error: "请先在 02 配置采集来源" };
  }

  const sourceType = sourceTypeOf(account);
  const url = resolveSourceUrl(account);

  if (!url) {
    return { ok: false, error: "请先在 02 配置采集来源和网址" };
  }

  return {
    ok: true,
    sourceType,
    url,
    account
  };
}

function resolveSourceUrl(account) {
  if (isDouyinPlatform(account.platform) && sourceTypeOf(account) === "keyword") {
    return account.url || buildDouyinSearchUrl(account.handle);
  }

  return account.url;
}

function collectionRunningMessage(source) {
  if (source.account.platform === "douyin") {
    return source.sourceType === "keyword"
      ? "正在打开抖音搜索页。若 Chrome 要求登录或验证，请完成后等待继续采集"
      : "正在打开抖音账号页。若 Chrome 要求登录或验证，请完成后等待继续采集";
  }

  return source.sourceType === "keyword" ? "正在采集关键词页面" : "正在采集账号内容";
}

function collectionEmptyMessage(source) {
  if (source.account.platform === "douyin") {
    return "没有采集到可用抖音样本。请确认弹出的 Chrome 已登录、页面能看到视频列表，再重试 1 条。";
  }

  return "没有采集到可用样本";
}

function selectSamplesForSource(account, samples) {
  return selectAnalysisSamples(samples, {
    now: new Date(),
    monthsBack: sourceTypeOf(account) === "keyword" ? 3 : "all",
    topLimit: 10,
    latestLimit: 10,
    fallbackToAvailableWhenEmpty: false
  });
}

function sourceTypeOf(account) {
  return account?.sourceType === "keyword" ? "keyword" : "account";
}

function methodologyTitleForSource(account) {
  return sourceTypeOf(account) === "keyword"
    ? `${account.handle} 关键词方法论`
    : `${platformLabel(account.platform)} ${account.handle} 方法论`;
}

function handleMethodologySave(event) {
  event.preventDefault();
  const methodology = workspace.methodologies.find((item) => item.id === selectedMethodologyId);

  if (!methodology) {
    return;
  }

  const form = new FormData(event.currentTarget);
  const next = createMethodologyVersion(methodology, {
    summary: text(form, "summary"),
    keywords: list(form, "keywords"),
    titlePatterns: list(form, "titlePatterns"),
    contentStructures: list(form, "contentStructures"),
    explosiveReasons: list(form, "explosiveReasons"),
    updateFrequency: text(form, "updateFrequency"),
    differentiators: list(form, "differentiators"),
    sourceSampleIds: latestVersion(methodology).sourceSampleIds ?? [],
    sampleSelectionRule: text(form, "sampleSelectionRule"),
    methodologyRecipe: {
      observations: list(form, "recipeObservations"),
      evidence: list(form, "recipeEvidence"),
      mechanisms: list(form, "recipeMechanisms"),
      boundaries: list(form, "recipeBoundaries"),
      productTransfers: list(form, "recipeProductTransfers"),
      generationRules: list(form, "recipeGenerationRules")
    },
    videoScriptFramework: {
      opening: text(form, "scriptOpening"),
      scene: text(form, "scriptScene"),
      misconception: text(form, "scriptMisconception"),
      turn: text(form, "scriptTurn"),
      method: text(form, "scriptMethod"),
      case: text(form, "scriptCase"),
      ending: text(form, "scriptEnding")
    },
    sourceVideoInsights: latestVersion(methodology).sourceVideoInsights ?? [],
    remixPrompt: text(form, "remixPrompt")
  });

  commit({
    ...workspace,
    methodologies: workspace.methodologies.map((item) => (item.id === next.id ? next : item)),
    updatedAt: new Date().toISOString()
  });
  showToast("方法论提示词已保存为新版本", "info");
}

async function handleRemixGeneratorSubmit(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  persistDraft("remix", formToDraft(event.currentTarget));
  const product = workspace.products.find((item) => item.id === text(form, "productId"));
  const methodology = workspace.methodologies.find((item) => item.id === selectedMethodologyId);

  if (!product || !methodology) {
    showToast("请先选择产品和方法论", "error");
    return;
  }

  try {
    await refreshModelGatewayStatus();
    const localPackage = createVideoMaterialPackage({
      product,
      methodologies: [methodology],
      platform: methodology.platform,
      goal: text(form, "goal") || "基于方法论生成二创口播稿"
    });
    const videoMaterialPackage = await attachModelDraft({
      task: "video-material-note",
      product,
      methodology,
      localPackage
    });

    activeStage = "video";
    contentPath = "video";
    globalThis.location.hash = "#video";
    commit(addVideoMaterialPackage(workspace, videoMaterialPackage));
    showToast("二创口播素材包已生成", "info");
  } catch (error) {
    showToast(error.message, "error");
  }
}

function handleReset() {
  workspace = resetWorkspace();
  selectedMethodologyId = "";
  render();
}

function commit(nextWorkspace) {
  workspace = nextWorkspace;
  saveWorkspace(workspace);
  render();
}

function renderProductList() {
  if (workspace.products.length === 0) {
    return `<p class="empty-state">还没有产品档案。先保存一个产品，后续生成内容会引用它。</p>`;
  }

  return `
    <div class="compact-list">
      ${workspace.products
        .map(
          (product) => `
            <article class="list-row">
              <strong>${escapeHtml(product.standard.name)}</strong>
              <span>${escapeHtml(product.standard.targetAudience)}</span>
            </article>
          `
        )
        .join("")}
    </div>
  `;
}

function renderProductOptions(placeholder = "", selectedValue = "") {
  const prefix = placeholder ? `<option value="">${placeholder}</option>` : "";

  return `${prefix}${workspace.products
    .map((product) => `<option value="${product.id}" ${product.id === selectedValue ? "selected" : ""}>${escapeHtml(product.standard.name)}</option>`)
    .join("")}`;
}

function renderProductHistoryPicker() {
  const select = workspace.products.length === 0
    ? `<select disabled><option>暂无历史产品</option></select>`
    : `<select data-action="load-product-history">
        <option value="">使用默认产品</option>
        ${workspace.products
          .map(
            (product) =>
              `<option value="${product.id}" ${product.id === selectedProductHistoryId ? "selected" : ""}>${escapeHtml(product.standard.name)}</option>`
          )
          .join("")}
      </select>`;

  return `
    <div class="form-wide history-control">
      <label>历史产品${select}</label>
      <button class="secondary-action" type="button" data-action="new-product">使用默认产品</button>
    </div>
  `;
}

function renderProductImageField(productDraft) {
  const imageAssets = draftImageAssets(productDraft);
  const preview = imageAssets.length > 0
    ? imageAssets
        .map(
          (asset) => `
            <figure class="product-image-preview">
              <img src="${escapeAttr(asset.data)}" alt="${escapeAttr(asset.name)}" />
              <figcaption>${escapeHtml(asset.name)}</figcaption>
            </figure>
          `
        )
        .join("")
    : `<div class="product-image-preview product-image-preview--empty"><span>未上传</span></div>`;

  return `
    <div class="product-image-field">
      <label>产品图片名
        <input name="images" required value="${escapeAttr(productDraft.images)}" />
      </label>
      <input type="hidden" name="imageAssets" value="${escapeAttr(productDraft.imageAssets)}" />
      <input type="hidden" name="imageData" value="${escapeAttr(productDraft.imageData)}" />
      <input type="hidden" name="imageMime" value="${escapeAttr(productDraft.imageMime)}" />
      <input type="hidden" name="imageFileName" value="${escapeAttr(productDraft.imageFileName)}" />
      <input class="visually-hidden" type="file" accept="image/*" multiple data-action="upload-product-image" id="product-image-upload" />
      <div class="product-image-field__actions">
        <label class="secondary-action file-upload-button" for="product-image-upload">上传图片</label>
        <div class="product-image-preview-grid" aria-label="产品图片预览">${preview}</div>
      </div>
    </div>
  `;
}

function renderAccountList() {
  if (workspace.accounts.length === 0) {
    return `<p class="empty-state">还没有采集来源。先保存对标账号或关键词来源。</p>`;
  }

  return `
    <div class="compact-list">
      ${workspace.accounts
        .map(
          (account) => `
            <article class="list-row">
              <strong>${escapeHtml(account.handle)}</strong>
              <span>${escapeHtml(sourceLabel(account))}</span>
            </article>
          `
        )
        .join("")}
    </div>
  `;
}

function renderAccountOptions(placeholder = "") {
  const prefix = placeholder ? `<option value="">${placeholder}</option>` : "";

  return `${prefix}${workspace.accounts
    .map((account) => `<option value="${account.id}">${escapeHtml(sourceLabel(account))}</option>`)
    .join("")}`;
}

function renderAccountHistoryPicker() {
  if (workspace.accounts.length === 0) {
    return `<label class="form-wide">历史来源<select disabled><option>暂无历史来源</option></select></label>`;
  }

  return `
    <label class="form-wide">历史来源
      <select data-action="load-account-history">
        <option value="">使用默认来源</option>
        ${workspace.accounts
          .map(
            (account) =>
              `<option value="${account.id}" ${account.id === selectedAccountHistoryId ? "selected" : ""}>${escapeHtml(sourceLabel(account))}</option>`
          )
          .join("")}
      </select>
    </label>
  `;
}

function accountControlState() {
  return workspace.accounts.length === 0 ? "disabled" : "";
}

function renderSampleTable() {
  if (workspace.samples.length === 0) {
    return `<p class="empty-state">还没有内容样本。先导入 3 到 5 条也能跑通第一轮分析。</p>`;
  }

  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>标题</th>
            <th>来源</th>
            <th>互动</th>
            <th>来源</th>
          </tr>
        </thead>
        <tbody>
          ${workspace.samples
            .map((sample) => {
              const account = workspace.accounts.find((item) => item.id === sample.accountId);
              return `
                <tr>
                  <td>${escapeHtml(sample.title)}</td>
                  <td>${escapeHtml(account?.handle ?? "未知账号")}</td>
                  <td>${sample.metrics.views ?? 0}/${sample.metrics.likes}/${sample.metrics.comments}/${sample.metrics.saves}/${sample.metrics.shares}</td>
                  <td>${escapeHtml(sample.source)}</td>
                </tr>
              `;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderMethodologyList() {
  if (workspace.methodologies.length === 0) {
    return `<p class="empty-state">还没有方法论。选择一个账号生成初版，然后手动编辑。</p>`;
  }

  return `
    <label class="methodology-select-label">
      当前方法论
      <select id="methodology-select">
        ${workspace.methodologies
          .map(
            (methodology) =>
              `<option value="${methodology.id}" ${methodology.id === selectedMethodologyId ? "selected" : ""}>${escapeHtml(methodology.title)}</option>`
          )
          .join("")}
      </select>
    </label>
  `;
}

function renderMethodologyOptions(placeholder = "", selectedValue = "") {
  const prefix = placeholder ? `<option value="">${placeholder}</option>` : "";

  return `${prefix}${workspace.methodologies
    .map(
      (methodology) =>
        `<option value="${methodology.id}" ${methodology.id === selectedValue ? "selected" : ""}>${escapeHtml(methodology.title)}</option>`
    )
    .join("")}`;
}

function renderMethodologyEditor() {
  const methodology = workspace.methodologies.find((item) => item.id === selectedMethodologyId);

  if (!methodology) {
    return "";
  }

  const version = latestVersion(methodology);
  const framework = normalizedFramework(version.videoScriptFramework);
  const recipe = normalizedRecipe(version.methodologyRecipe);
  const sourceSampleIds = version.sourceSampleIds ?? [];

  return `
    <div class="methodology-workbench">
      <aside class="source-video-board">
        <div class="version-badge">v${version.version} · 引用 ${sourceSampleIds.length} 条样本</div>
        ${renderModelDraft(methodology.modelDraft)}
        <h3>样本选择依据</h3>
        <p>${escapeHtml(version.sampleSelectionRule || "还没有样本选择依据，保存后会进入新版本。")}</p>
        <h3>创作配方</h3>
        <pre class="methodology-recipe-preview">${escapeHtml(formatMethodologyRecipe(recipe))}</pre>
        ${renderMethodologyQuality(version)}
        ${renderMethodologyTestTopics(methodology, version)}
        ${renderSourceVideoInsights(version)}
      </aside>
      <form id="methodology-editor" class="methodology-editor">
        <label>总结<textarea name="summary">${escapeHtml(version.summary)}</textarea></label>
        <label>样本选择依据<textarea name="sampleSelectionRule">${escapeHtml(version.sampleSelectionRule ?? "")}</textarea></label>
        <label>关键词<input name="keywords" value="${escapeAttr((version.keywords ?? []).join(", "))}" /></label>
        <label>标题结构<input name="titlePatterns" value="${escapeAttr((version.titlePatterns ?? []).join(", "))}" /></label>
        <label>内容结构<textarea name="contentStructures">${escapeHtml((version.contentStructures ?? []).join(", "))}</textarea></label>
        <div class="methodology-recipe-grid">
          <label>观察<textarea name="recipeObservations">${escapeHtml(recipe.observations.join("\n"))}</textarea></label>
          <label>证据<textarea name="recipeEvidence">${escapeHtml(recipe.evidence.join("\n"))}</textarea></label>
          <label>判断/机制<textarea name="recipeMechanisms">${escapeHtml(recipe.mechanisms.join("\n"))}</textarea></label>
          <label>边界<textarea name="recipeBoundaries">${escapeHtml(recipe.boundaries.join("\n"))}</textarea></label>
          <label>产品迁移<textarea name="recipeProductTransfers">${escapeHtml(recipe.productTransfers.join("\n"))}</textarea></label>
          <label>生成规则<textarea name="recipeGenerationRules">${escapeHtml(recipe.generationRules.join("\n"))}</textarea></label>
        </div>
        <div class="script-framework-grid">
          <label>开头<input name="scriptOpening" value="${escapeAttr(framework.opening)}" /></label>
          <label>场景<input name="scriptScene" value="${escapeAttr(framework.scene)}" /></label>
          <label>误区<input name="scriptMisconception" value="${escapeAttr(framework.misconception)}" /></label>
          <label>转折<input name="scriptTurn" value="${escapeAttr(framework.turn)}" /></label>
          <label>方法<input name="scriptMethod" value="${escapeAttr(framework.method)}" /></label>
          <label>案例<input name="scriptCase" value="${escapeAttr(framework.case)}" /></label>
          <label>结尾<input name="scriptEnding" value="${escapeAttr(framework.ending)}" /></label>
        </div>
        <label>爆的原因<textarea name="explosiveReasons">${escapeHtml((version.explosiveReasons ?? []).join(", "))}</textarea></label>
        <label>更新频率<input name="updateFrequency" value="${escapeAttr(version.updateFrequency)}" /></label>
        <label>差异化定位<input name="differentiators" value="${escapeAttr((version.differentiators ?? []).join(", "))}" /></label>
        <label>可编辑二创 Prompt<textarea name="remixPrompt" class="remix-prompt-textarea" spellcheck="false">${escapeHtml(version.remixPrompt ?? "")}</textarea></label>
        <button class="primary-action" type="submit"><span aria-hidden="true">+</span> 保存为新版本</button>
      </form>
    </div>
  `;
}

function renderSourceVideoInsights(version) {
  const insights = version.sourceVideoInsights ?? [];
  const sourceSampleIds = version.sourceSampleIds ?? [];
  const insightBySampleId = new Map(insights.map((insight) => [insight.sampleId, insight]));
  const sampleIds = sourceSampleIds.length ? sourceSampleIds : insights.map((insight) => insight.sampleId);

  if (sampleIds.length === 0) {
    return `<p class="empty-state">还没有引用样本。先在 03 自动采集，或在 04 从已有样本生成草稿。</p>`;
  }

  return `
    <div class="source-video-list">
      ${sampleIds
        .map((sampleId) => {
          const sample = workspace.samples.find((item) => item.id === sampleId);
          const insight = insightBySampleId.get(sampleId) ?? {};
          const title = insight.title || sample?.title || "未命名样本";

          return `
            <article class="source-video-card">
              <strong>${escapeHtml(title)}</strong>
              <span>${escapeHtml(sample ? metricLine(sample.metrics) : insight.interaction || "暂无互动数据")}</span>
              <p>${escapeHtml(insight.hook || "开头类型待补充")}</p>
              <p>${escapeHtml(insight.structure || "结构待补充")}</p>
              <p>${escapeHtml(insight.proof || "信任证据待补充")}</p>
              <p>${escapeHtml(insight.mechanism || "爆款机制待补充")}</p>
              <p>${escapeHtml(insight.boundary || "不可照搬边界待补充")}</p>
              <p>${escapeHtml(insight.transferHint || "产品迁移建议待补充")}</p>
            </article>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderMethodologyQuality(version) {
  const report = evaluateMethodologyRecipe(version);

  return `
    <div class="methodology-quality methodology-quality--${escapeAttr(report.status)}">
      <div class="methodology-quality__head">
        <strong>自检 ${report.score}%</strong>
        <span>${escapeHtml(report.summary)}</span>
      </div>
      <div class="methodology-quality__checks">
        ${report.checks
          .map(
            (check) => `
              <span class="${check.passed ? "is-passed" : "is-missing"}">
                ${check.passed ? "通过" : "待补"} · ${escapeHtml(check.label)}
              </span>
            `
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderMethodologyTestTopics(methodology, version) {
  const product = latestProductForGeneration();
  const topics = buildMethodologyTestTopics({
    product,
    methodologyTitle: methodology.title,
    version,
    count: 10
  });

  return `
    <details class="methodology-test-topics">
      <summary>10 条测试选题</summary>
      <div class="methodology-test-topic-list">
        ${topics
          .map(
            (topic) => `
              <article>
                <strong>${escapeHtml(topic.title)}</strong>
                <p>${escapeHtml(topic.hook)}</p>
                <span>${escapeHtml(topic.mechanism)}</span>
              </article>
            `
          )
          .join("")}
      </div>
    </details>
  `;
}

function renderRemixGenerator() {
  const methodology = workspace.methodologies.find((item) => item.id === selectedMethodologyId);

  if (!methodology) {
    return "";
  }

  const remixDraft = getDraft("remix");
  const defaultProductId =
    workspace.products.find((product) => product.id === remixDraft.productId)?.id ??
    workspace.products[workspace.products.length - 1]?.id ??
    "";

  return `
    <form id="remix-generator-form" class="remix-generator" data-draft-key="remix">
      <div>
        <strong>二创生成器</strong>
        <span>用当前方法论生成口播素材包，生成后进入视频区。</span>
      </div>
      <label>产品档案<select name="productId" required ${graphicControlState()}>${renderProductOptions("选择产品", defaultProductId)}</select></label>
      <label>生成目标<input name="goal" value="${escapeAttr(remixDraft.goal || "生成一条可二创的视频口播稿")}" ${graphicControlState()} /></label>
      <button class="primary-action" type="submit" ${graphicControlState()}><span aria-hidden="true">+</span> 生成二创口播稿</button>
    </form>
  `;
}

function renderGraphicPackages() {
  if (workspace.products.length === 0 || workspace.methodologies.length === 0) {
    return `<p class="empty-state">需要至少 1 个产品档案和 1 套方法论，才能生成图文发布包。</p>`;
  }

  if (workspace.graphicPackages.length === 0) {
    return `<p class="empty-state">还没有图文包。生成后可以复制文案并下载封面和配图。</p>`;
  }

  const orderedPackages = [...workspace.graphicPackages].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const [latestPackage, ...historyPackages] = orderedPackages;

  return `
    <div class="graphic-package-list">
      ${renderGraphicPackage(latestPackage, { featured: true })}
      ${
        historyPackages.length > 0
          ? `<details class="history-drawer">
              <summary>历史生成清单 <span>${historyPackages.length} 个旧图文包</span></summary>
              <div class="history-drawer__list">
                ${historyPackages.map((graphicPackage) => renderGraphicPackage(graphicPackage, { featured: false })).join("")}
              </div>
            </details>`
          : ""
      }
    </div>
  `;
}

function renderGraphicPackage(graphicPackage, options = {}) {
  const allAssets = [graphicPackage.assets.cover, ...graphicPackage.assets.supportingImages];
  const featured = Boolean(options.featured);

  return `
    <article class="graphic-package ${featured ? "graphic-package--featured" : "graphic-package--history"}">
      <div class="graphic-package__header">
        <div>
          ${featured ? `<div class="generation-badge">LATEST · 新生成结果优先看这里</div>` : ""}
          <strong>${escapeHtml(graphicPackage.selectedTitle)}</strong>
          <span>${escapeHtml(formatDateTime(graphicPackage.createdAt))} · ${graphicPackage.tags.map((tag) => `#${escapeHtml(tag)}`).join(" ")}</span>
        </div>
        <button class="secondary-action" type="button" data-action="copy-package" data-package-id="${graphicPackage.id}">复制文案</button>
      </div>
      <div class="title-candidates">
        ${graphicPackage.titleCandidates.map((title) => `<span>${escapeHtml(title)}</span>`).join("")}
      </div>
      <div class="copy-preview">${escapeHtml(graphicPackage.body)}</div>
      ${renderModelDraft(graphicPackage.modelDraft)}
      ${renderImageGeneration(graphicPackage.imageGeneration)}
      ${renderImagePromptEditor(graphicPackage)}
      <div class="advice-list">
        ${graphicPackage.publishingAdvice.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
      </div>
      <div class="asset-grid">
        ${allAssets.map((asset) => renderGraphicAsset(graphicPackage.id, asset)).join("")}
      </div>
      <div class="citation-line">引用方法论：${graphicPackage.methodologyCitations
        .map((citation) => `${escapeHtml(citation.methodologyTitle)} v${citation.version}`)
        .join(" / ")}</div>
    </article>
  `;
}

function renderImagePromptEditor(graphicPackage) {
  const prompt = imagePromptForPackage(graphicPackage);

  return `
    <div class="image-prompt-editor">
      <label>MiniMax image-01 中文 Prompt
        <textarea data-field="image-prompt" spellcheck="false">${escapeHtml(prompt)}</textarea>
      </label>
      <div class="image-prompt-editor__actions">
        <button class="primary-action" type="button" data-action="regenerate-cover" data-package-id="${graphicPackage.id}">
          重新生图
        </button>
        <button class="secondary-action" type="button" data-action="copy-image-prompt" data-package-id="${graphicPackage.id}">
          复制 Prompt
        </button>
      </div>
    </div>
  `;
}

function imagePromptForPackage(graphicPackage) {
  const existingPrompt = graphicPackage.imageGeneration?.prompt || graphicPackage.assets?.cover?.prompt || "";

  if (existingPrompt.trim() && hasChineseText(existingPrompt)) {
    return existingPrompt;
  }

  const product = workspace.products.find((item) => item.id === graphicPackage.productProfileId);
  const methodologyId = graphicPackage.methodologyCitations?.[0]?.methodologyId ?? "";
  const methodology = workspace.methodologies.find((item) => item.id === methodologyId);

  return product ? buildGraphicImagePrompt({ product, methodology, graphicPackage }) : "";
}

function hasChineseText(value) {
  return /[\u4e00-\u9fff]/u.test(String(value ?? ""));
}

function renderGraphicAsset(packageId, asset) {
  return `
    <div class="asset-card">
      <div class="asset-card__meta">
        <strong>${escapeHtml(asset.title ?? asset.id)}</strong>
        <span>${escapeHtml(asset.caption ?? asset.filename)}</span>
      </div>
      <div class="svg-preview">${asset.svg}</div>
      <button class="secondary-action" type="button" data-action="download-svg" data-package-id="${packageId}" data-asset-id="${asset.id}">下载 ${escapeHtml(asset.filename)}</button>
    </div>
  `;
}

function renderVideoMaterialPackages() {
  if (workspace.products.length === 0 || workspace.methodologies.length === 0) {
    return `<p class="empty-state">需要至少 1 个产品档案和 1 套方法论，才能生成视频素材包。</p>`;
  }

  if (workspace.videoMaterialPackages.length === 0) {
    return `<p class="empty-state">还没有视频素材包。生成后可以下载口播稿、字幕、分镜和制作简报。</p>`;
  }

  const orderedPackages = [...workspace.videoMaterialPackages].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const [latestPackage, ...historyPackages] = orderedPackages;

  return `
    <div class="graphic-package-list">
      ${renderVideoMaterialPackage(latestPackage, { featured: true })}
      ${
        historyPackages.length > 0
          ? `<details class="history-drawer">
              <summary>历史视频素材包 <span>${historyPackages.length} 个旧素材包</span></summary>
              <div class="history-drawer__list">
                ${historyPackages.map((videoPackage) => renderVideoMaterialPackage(videoPackage, { featured: false })).join("")}
              </div>
            </details>`
          : ""
      }
    </div>
  `;
}

function renderVideoMaterialPackage(videoPackage, options = {}) {
  const featured = Boolean(options.featured);

  return `
    <article class="graphic-package video-package ${featured ? "graphic-package--featured" : "graphic-package--history"}">
      <div class="graphic-package__header">
        <div>
          ${featured ? `<div class="generation-badge">LATEST · 最新视频素材包</div>` : ""}
          <strong>${escapeHtml(videoPackage.title)}</strong>
          <span>${videoPackage.tags.map((tag) => `#${escapeHtml(tag)}`).join(" ")}</span>
        </div>
        <div class="package-actions">
          ${renderVideoBundleButton("material", videoPackage.id)}
          ${renderSingleDownloads("material", videoPackage.id, videoPackage.materialFiles)}
        </div>
      </div>
      <div class="copy-preview">${escapeHtml(videoPackage.script)}</div>
      ${renderModelDraft(videoPackage.modelDraft)}
      <div class="storyboard-grid">
        ${videoPackage.storyboard
          .map(
            (item) => `
              <div class="storyboard-card">
                <strong>${item.step}. ${escapeHtml(item.duration)}</strong>
                <span>${escapeHtml(item.frame)}</span>
                <p>${escapeHtml(item.narration)}</p>
              </div>
            `
          )
          .join("")}
      </div>
      <div class="advice-list">
        <span>${escapeHtml(videoPackage.bgmSuggestion)}</span>
        <span>${escapeHtml(videoPackage.commentPrompt)}</span>
      </div>
      <div class="citation-line">引用方法论：${videoPackage.methodologyCitations
        .map((citation) => `${escapeHtml(citation.methodologyTitle)} v${citation.version}`)
        .join(" / ")}</div>
    </article>
  `;
}

function renderVideoFinishedPackages() {
  if (workspace.videoMaterialPackages.length === 0) {
    return `<p class="empty-state">需要先生成至少 1 个视频素材包，才能生成视频成品包。</p>`;
  }

  if (workspace.videoFinishedPackages.length === 0) {
    return `<p class="empty-state">还没有视频成品包。生成后会显示视频方式、任务状态和下载入口。</p>`;
  }

  return `
    <div class="graphic-package-list">
      ${[...workspace.videoFinishedPackages]
        .reverse()
        .map(renderVideoFinishedPackage)
        .join("")}
    </div>
  `;
}

function renderVideoFinishedPackage(videoPackage) {
  const textVideoSpec = textVideoSpecForPackage(videoPackage);

  return `
    <article class="graphic-package video-package">
      <div class="graphic-package__header">
        <div>
          <strong>${escapeHtml(videoPackage.title)}</strong>
          <span>${escapeHtml(modeLabel(videoPackage.mode))} · ${escapeHtml(videoPackage.providerJob.status)}</span>
        </div>
        <div class="package-actions">
          ${
            textVideoSpec
              ? `<button class="primary-action" type="button" data-action="render-text-video" data-package-id="${videoPackage.id}">生成并下载视频 MP4</button>`
              : ""
          }
          ${renderVideoBundleButton("finished", videoPackage.id)}
          ${renderSingleDownloads("finished", videoPackage.id, videoPackage.downloads)}
        </div>
      </div>
      ${textVideoSpec ? renderVideoRenderProgress(videoPackage.id) : ""}
      <div class="copy-preview">${escapeHtml(videoPackage.videoDescription)}\n\n${escapeHtml(videoPackage.providerJob.currentStep)}</div>
      ${renderTextVideoSpec(videoPackage)}
      <div class="advice-list">
        ${videoPackage.publishingChecklist.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}
      </div>
      <div class="citation-line">兜底素材包：${escapeHtml(videoPackage.fallbackMaterialPackageId)}</div>
    </article>
  `;
}

function renderVideoRenderProgress(packageId) {
  return `
    <div class="video-render-progress" data-video-progress="${packageId}" aria-live="polite">
      <div class="video-render-progress__header">
        <strong data-progress-label>等待生成</strong>
        <span data-progress-percent>0%</span>
      </div>
      <div class="video-render-progress__track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
        <span data-progress-fill style="width: 0%"></span>
      </div>
      <small data-progress-detail>点击生成后会显示实时进度。</small>
      <a class="video-render-progress__download" data-progress-download hidden>下载已生成视频</a>
    </div>
  `;
}

function renderTextVideoSpec(videoPackage) {
  const spec = textVideoSpecForPackage(videoPackage);

  if (!spec) {
    return "";
  }

  return `
    <div class="text-video-spec">
      <strong>全文同步校验：${spec.verification?.normalizedEqual ? "已通过" : "待检查"}</strong>
      <span>${spec.segments.length} 屏 · 约 ${Math.round(spec.totalDurationMs / 1000)} 秒 · 口播文字 100% 上屏</span>
    </div>
  `;
}

function renderVideoBundleButton(packageType, packageId) {
  return `<button class="primary-action primary-action--bundle" type="button" data-action="download-video-bundle" data-package-type="${packageType}" data-package-id="${packageId}">下载素材总包 ZIP</button>`;
}

function renderSingleDownloads(packageType, packageId, files) {
  return `
    <details class="package-more">
      <summary>单独下载</summary>
      <div class="package-more__grid">
        ${files.map((file) => renderVideoDownloadButton(packageType, packageId, file)).join("")}
      </div>
    </details>
  `;
}

function renderVideoDownloadButton(packageType, packageId, file) {
  return `<button class="secondary-action" type="button" data-action="download-video-file" data-package-type="${packageType}" data-package-id="${packageId}" data-file-id="${file.id}">下载${escapeHtml(videoFileLabel(file))}</button>`;
}

function renderModelDraft(modelDraft) {
  if (!modelDraft) {
    return "";
  }

  return `
    <div class="model-draft">
      <strong>${modelDraft.status === "ok" ? `模型草稿 · ${escapeHtml(modelDraft.model)}` : "模型兜底状态"}</strong>
      <p>${escapeHtml(modelDraft.text)}</p>
    </div>
  `;
}

function renderImageGeneration(imageGeneration) {
  if (!imageGeneration) {
    return "";
  }

  return `
    <div class="model-draft model-draft--image">
      <strong>${imageGeneration.status === "ok" ? `生图模型 · ${escapeHtml(imageGeneration.model)}` : "生图兜底状态"}</strong>
      <p>${escapeHtml(imageGeneration.text)}</p>
    </div>
  `;
}

function renderVideoMaterialOptions(placeholder = "", selectedValue = "") {
  const prefix = placeholder ? `<option value="" ${selectedValue ? "" : "selected"}>${placeholder}</option>` : "";

  return `${prefix}${workspace.videoMaterialPackages
    .map((videoPackage) => `<option value="${videoPackage.id}" ${videoPackage.id === selectedValue ? "selected" : ""}>${escapeHtml(videoPackage.title)}</option>`)
    .join("")}`;
}

function graphicControlState() {
  return workspace.products.length === 0 || workspace.methodologies.length === 0 ? "disabled" : "";
}

function videoFinishedControlState() {
  return workspace.videoMaterialPackages.length === 0 ? "disabled" : "";
}

function latestVersion(methodology) {
  return methodology.versions[methodology.versions.length - 1];
}

function normalizedFramework(framework = {}) {
  return {
    opening: String(framework.opening ?? "一句话点中用户痛点或提出反常识判断"),
    scene: String(framework.scene ?? "描述目标用户熟悉的具体场景"),
    misconception: String(framework.misconception ?? "指出大多数人的错误做法"),
    turn: String(framework.turn ?? "提出新的核心判断"),
    method: String(framework.method ?? "给出 2-3 个具体步骤或判断标准"),
    case: String(framework.case ?? "用自己的案例、观察或产品使用场景证明"),
    ending: String(framework.ending ?? "引导评论、收藏、私信或关注")
  };
}

function normalizedRecipe(recipe = {}) {
  const listValue = (value, fallback) => {
    if (Array.isArray(value)) {
      const items = value.map((item) => String(item ?? "").trim()).filter(Boolean);
      return items.length ? items : fallback;
    }

    const items = String(value ?? "")
      .split(/[,，、\n]/)
      .map((item) => item.trim())
      .filter(Boolean);

    return items.length ? items : fallback;
  };

  return {
    observations: listValue(recipe.observations, ["样本反复出现的选题、开头、结构和互动共性。"]),
    evidence: listValue(recipe.evidence, ["引用具体样本、互动数据、评论或正文细节说明判断来源。"]),
    mechanisms: listValue(recipe.mechanisms, ["说明真正起作用的心理触发、身份冲突、反常识或信任机制。"]),
    boundaries: listValue(recipe.boundaries, ["指出原句、包装、偶然热点和不适配人设不能照搬。"]),
    productTransfers: listValue(recipe.productTransfers, ["把打法翻译成自己的产品、人群、场景、案例和卖点。"]),
    generationRules: listValue(recipe.generationRules, ["按开头、场景、产品露出、证据和结尾引导生成下一条内容。"])
  };
}

function metricLine(metrics = {}) {
  return [
    `播放 ${metrics.views ?? metrics.playCount ?? metrics.plays ?? 0}`,
    `赞 ${metrics.likes ?? 0}`,
    `评 ${metrics.comments ?? 0}`,
    `藏 ${metrics.saves ?? 0}`,
    `转 ${metrics.shares ?? 0}`
  ].join(" / ");
}

function latestProductForGeneration() {
  const remixDraft = getDraft("remix");
  const graphicDraft = getDraft("graphic");
  const materialDraft = getDraft("videoMaterial");

  return (
    workspace.products.find((product) => product.id === remixDraft.productId) ??
    workspace.products.find((product) => product.id === graphicDraft.productId) ??
    workspace.products.find((product) => product.id === materialDraft.productId) ??
    workspace.products[workspace.products.length - 1] ??
    null
  );
}

function getPackageFormDefaults(draftKey, packages) {
  const draft = getDraft(draftKey);
  const latestPackage = [...packages].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const latestMethodologyId = latestPackage?.methodologyCitations?.[0]?.methodologyId ?? "";
  const productId =
    workspace.products.find((product) => product.id === draft.productId)?.id ??
    workspace.products.find((product) => product.id === latestPackage?.productProfileId)?.id ??
    workspace.products[0]?.id ??
    "";
  const methodologyId =
    workspace.methodologies.find((methodology) => methodology.id === draft.methodologyId)?.id ??
    workspace.methodologies.find((methodology) => methodology.id === latestMethodologyId)?.id ??
    selectedMethodologyId ??
    workspace.methodologies[0]?.id ??
    "";

  return {
    productId,
    methodologyId
  };
}

function getVideoFinishedFormDefaults() {
  const draft = getDraft("videoFinished");
  const latestFinished = [...workspace.videoFinishedPackages].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const latestMaterial = getLatestVideoMaterialPackage();
  const mode = ["text-sync", "background", "digital-human"].includes(draft.mode)
    ? draft.mode
    : latestFinished?.mode ?? "text-sync";
  const materialPackageId =
    workspace.videoMaterialPackages.find((item) => item.id === draft.materialPackageId)?.id ??
    workspace.videoMaterialPackages.find((item) => item.id === latestFinished?.materialPackageId)?.id ??
    latestMaterial?.id ??
    "";
  const provider = draft.provider || latestFinished?.provider || (mode === "text-sync" ? "local-text-renderer" : "local-fallback");

  return {
    materialPackageId,
    mode,
    provider
  };
}

function getLatestVideoMaterialPackage() {
  return [...workspace.videoMaterialPackages].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
}

function textVideoSpecForPackage(videoPackage) {
  if (videoPackage?.textVideoSpec) {
    return videoPackage.textVideoSpec;
  }

  const script = scriptTextForVideoPackage(videoPackage);

  if (!script) {
    return null;
  }

  try {
    return createTextSyncVideoSpec({
      script,
      title: videoPackage.title,
      seed: stableTextVideoSeed(videoPackage.id || videoPackage.title)
    });
  } catch {
    return null;
  }
}

function stableTextVideoSeed(value) {
  return [...String(value ?? "")].reduce((total, char) => total + char.charCodeAt(0), 17);
}

function setVideoRenderProgress(
  packageId,
  { percent = 0, label = "", detail = "", active = false, complete = false, error = false, downloadUrl = "", filename = "", clearDownload = false } = {}
) {
  const progress = document.querySelector(`[data-video-progress="${cssEscape(packageId)}"]`);

  if (!progress) {
    return;
  }

  const value = Math.max(0, Math.min(100, Math.round(percent)));
  progress.classList.toggle("is-active", active || complete || error);
  progress.classList.toggle("is-complete", complete);
  progress.classList.toggle("is-error", error);
  setOptionalText(progress, "[data-progress-label]", label);
  setOptionalText(progress, "[data-progress-percent]", `${value}%`);
  setOptionalText(progress, "[data-progress-detail]", detail);

  const fill = progress.querySelector("[data-progress-fill]");
  const progressbar = progress.querySelector("[role='progressbar']");
  const downloadLink = progress.querySelector("[data-progress-download]");

  if (fill) {
    fill.style.width = `${value}%`;
  }

  if (progressbar) {
    progressbar.setAttribute("aria-valuenow", String(value));
  }

  if (downloadLink && clearDownload) {
    downloadLink.hidden = true;
    downloadLink.removeAttribute("href");
    downloadLink.removeAttribute("download");
  }

  if (downloadLink && downloadUrl) {
    downloadLink.href = downloadUrl;
    downloadLink.download = filename || "video.mp4";
    downloadLink.hidden = false;
  }
}

function setOptionalText(rootElement, selector, value) {
  const element = rootElement.querySelector(selector);

  if (element) {
    element.textContent = value;
  }
}

function cssEscape(value) {
  if (window.CSS?.escape) {
    return window.CSS.escape(String(value));
  }

  return String(value).replace(/"/g, '\\"');
}

function scriptTextForVideoPackage(videoPackage) {
  const directScript = String(videoPackage?.script ?? "").trim();

  if (directScript) {
    return directScript;
  }

  const scriptFile = (videoPackage?.downloads ?? []).find((file) => file.id === "script" || file.filename === "voiceover-script.txt");
  return extractVoiceoverScript(scriptFile?.content);
}

function extractVoiceoverScript(content) {
  const raw = String(content ?? "").trim();

  if (!raw) {
    return "";
  }

  const withoutTags = raw.replace(/\n标签：[\s\S]*$/u, "").trim();
  const paragraphs = withoutTags
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  if (paragraphs.length >= 2) {
    return paragraphs.slice(1).join("\n\n");
  }

  return withoutTags;
}

function findGraphicAsset(graphicPackage, assetId) {
  if (!graphicPackage) {
    return null;
  }

  return [graphicPackage.assets.cover, ...graphicPackage.assets.supportingImages].find((asset) => asset.id === assetId);
}

function findVideoFile(packageType, packageId, fileId) {
  const videoPackage = findVideoPackage(packageType, packageId);
  const files = videoFilesForPackage(packageType, videoPackage);

  return files.find((file) => file.id === fileId);
}

function findVideoPackage(packageType, packageId) {
  const collection = packageType === "finished" ? workspace.videoFinishedPackages : workspace.videoMaterialPackages;
  return collection.find((item) => item.id === packageId);
}

function videoFilesForPackage(packageType, videoPackage) {
  return packageType === "finished" ? videoPackage?.downloads ?? [] : videoPackage?.materialFiles ?? [];
}

function videoFileLabel(file) {
  const labels = {
    script: "口播稿",
    subtitles: "字幕",
    storyboard: "分镜",
    "production-brief": "制作简报",
    "finished-brief": "成品说明",
    "assembly-outline": "剪辑说明",
    "text-video-spec": "视频规格"
  };

  return labels[file.id] ?? file.filename ?? "文件";
}

function localizedVideoFilename(file) {
  const names = {
    script: "01-口播稿.txt",
    subtitles: "02-字幕.srt",
    storyboard: "03-分镜.json",
    "production-brief": "04-制作简报.txt",
    "text-video-spec": "05-全文同步视频规格.json",
    "finished-brief": "06-成品说明.txt",
    "assembly-outline": "07-剪辑组装说明.txt"
  };

  return names[file.id] ?? file.filename ?? "素材文件.txt";
}

function buildVideoBundleReadme(videoPackage, packageType) {
  return [
    `标题：${videoPackage.title}`,
    `类型：${packageType === "finished" ? "视频成品包素材" : "视频素材包"}`,
    "",
    "文件说明：",
    "01-口播稿.txt：可直接用于配音或口播录制。",
    "02-字幕.srt：字幕文件，可导入剪辑软件。",
    "03-分镜.json：画面分镜和每段口播对应关系。",
    "04-制作简报.txt：产品、方法论和制作要求。",
    "05-全文同步视频规格.json：本地视频生成器使用的画面规格，只有全文同步模式会出现。",
    "06-成品说明.txt：成品任务和发布前检查。",
    "07-剪辑组装说明.txt：人工剪辑时的轨道安排。",
    "",
    "说明：如果要生成真正的视频文件，请点击页面上的「生成并下载视频 MP4」。素材总包只打包制作文件，不包含临时生成出来的视频文件。"
  ].join("\n");
}

function getDraft(key) {
  return {
    ...(defaultDrafts[key] ?? {}),
    ...(workspace.formDrafts?.[key] ?? {})
  };
}

function getProductFormDraft() {
  const selected = workspace.products.find((item) => item.id === selectedProductHistoryId);
  return {
    ...getDraft("product"),
    ...(selected ? productToDraft(selected) : {})
  };
}

function getAccountFormDraft() {
  const selected = workspace.accounts.find((item) => item.id === selectedAccountHistoryId);
  return {
    ...getDraft("account"),
    ...(selected ? accountToDraft(selected) : {})
  };
}

function productToDraft(product) {
  return {
    name: product.standard?.name ?? "",
    images: (product.standard?.images ?? []).join(", "),
    imageAssets: JSON.stringify(product.advanced?.imageAssets ?? legacyImageAssets(product)),
    imageData: product.advanced?.imageData ?? "",
    imageMime: product.advanced?.imageMime ?? "",
    imageFileName: product.advanced?.imageFileName ?? "",
    usage: product.standard?.usage ?? "",
    coreEffect: product.standard?.coreEffect ?? "",
    targetAudience: product.standard?.targetAudience ?? "",
    sellingPoints: (product.standard?.sellingPoints ?? []).join(", "),
    priceSpec: product.standard?.priceSpec ?? "",
    cautions: product.standard?.cautions ?? "",
    forbiddenClaims: (product.advanced?.forbiddenClaims ?? []).join(", "),
    tonePreference: product.advanced?.tonePreference ?? ""
  };
}

function accountToDraft(account) {
  return {
    sourceType: account.sourceType ?? "account",
    platform: account.platform ?? "xiaohongshu",
    handle: account.handle ?? "",
    url: account.url ?? ""
  };
}

function formToDraft(form) {
  return Object.fromEntries(
    [...new FormData(form).entries()].map(([key, value]) => [key, String(value ?? "")])
  );
}

function draftImageAssets(productDraft) {
  const parsedAssets = parseImageAssets(productDraft.imageAssets);

  if (parsedAssets.length > 0) {
    return parsedAssets;
  }

  if (productDraft.imageData) {
    return [
      {
        name: productDraft.imageFileName || productDraft.images || "product-image",
        mime: productDraft.imageMime || "image/*",
        data: productDraft.imageData
      }
    ];
  }

  return [];
}

function legacyImageAssets(product) {
  const imageData = product.advanced?.imageData ?? "";

  if (!imageData) {
    return [];
  }

  return [
    {
      name: product.advanced?.imageFileName || product.standard?.images?.[0] || "product-image",
      mime: product.advanced?.imageMime || "image/*",
      data: imageData
    }
  ];
}

function parseImageAssets(value) {
  if (Array.isArray(value)) {
    return normalizeImageAssets(value);
  }

  try {
    return normalizeImageAssets(JSON.parse(String(value || "[]")));
  } catch {
    return [];
  }
}

function normalizeImageAssets(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((asset) => ({
      name: String(asset?.name ?? "").trim(),
      mime: String(asset?.mime ?? "").trim(),
      data: String(asset?.data ?? "").trim()
    }))
    .filter((asset) => asset.name && asset.data);
}

function uniqueImageAssets(assets) {
  const seen = new Set();

  return normalizeImageAssets(assets).filter((asset) => {
    const key = `${asset.name}:${asset.data.length}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

async function readImageFileAsset(file) {
  return {
    name: file.name,
    mime: file.type,
    data: await readFileAsDataUrl(file)
  };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result ?? "")));
    reader.addEventListener("error", () => reject(reader.error ?? new Error("无法读取文件")));
    reader.readAsDataURL(file);
  });
}

function persistDraft(key, draft) {
  if (!key) {
    return;
  }

  workspace = updateFormDraft(workspace, key, draft);
  saveWorkspace(workspace);
}

function downloadTextFile(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mime });
  downloadBlob(filename, blob, mime);
}

function downloadBlob(filename, blob, mime = "application/octet-stream") {
  const finalBlob = blob.type ? blob : new Blob([blob], { type: mime });
  const url = createObjectDownloadUrl(finalBlob);
  triggerBrowserDownload(filename, url);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function createObjectDownloadUrl(blob) {
  return URL.createObjectURL(blob);
}

function triggerBrowserDownload(filename, url) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

function createZipBlob(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const filename = safeZipEntryName(file.filename);
    const nameBytes = encoder.encode(filename);
    const dataBytes = encoder.encode(String(file.content ?? ""));
    const crc = crc32(dataBytes);
    const { time, date } = dosDateTime(new Date());
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);

    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, time, true);
    localView.setUint16(12, date, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, dataBytes.length, true);
    localView.setUint32(22, dataBytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, time, true);
    centralView.setUint16(14, date, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, dataBytes.length, true);
    centralView.setUint32(24, dataBytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralStart = offset;
  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralStart, true);

  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function safeZipEntryName(filename) {
  return String(filename ?? "素材文件.txt").replace(/[\\/:*?"<>|]+/g, "-");
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function crc32(bytes) {
  let crc = 0xffffffff;

  for (const byte of bytes) {
    crc = (crc >>> 8) ^ crc32Table[(crc ^ byte) & 0xff];
  }

  return (crc ^ 0xffffffff) >>> 0;
}

const crc32Table = (() => {
  const table = new Uint32Array(256);

  for (let index = 0; index < 256; index += 1) {
    let value = index;

    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }

    table[index] = value >>> 0;
  }

  return table;
})();

function safeDownloadName(value) {
  return String(value ?? "video")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 80) || "video";
}

function modeLabel(mode) {
  if (mode === "digital-human") return "数字人";
  if (mode === "text-sync") return "全文同步文字";
  return "风景/星空背景";
}

function text(form, name) {
  return String(form.get(name) ?? "").trim();
}

function list(form, name) {
  return text(form, name)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function number(form, name) {
  return Number(text(form, name)) || 0;
}

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function platformLabel(platform) {
  if (platform === "douyin") {
    return "抖音";
  }

  if (platform === "videohao") {
    return "视频号（暂不做）";
  }

  return "小红书";
}

function sourceLabel(account) {
  return sourceTypeOf(account) === "keyword"
    ? `${platformLabel(account.platform)} · 关键词 · ${account.handle}`
    : `${platformLabel(account.platform)} · 对标账号 · ${account.handle}`;
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.textContent = message;
  document.body.append(toast);
  setTimeout(() => toast.remove(), 2600);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll('"', "&quot;");
}

function formatDateTime(value) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function routeFromHash() {
  return normalizeStage(globalThis.location?.hash?.replace("#", ""));
}

function normalizeStage(value) {
  return ["setup", "collect", "methodology", "graphic", "video"].includes(value) ? value : "setup";
}

async function refreshGenerationGatewayStatus() {
  await Promise.all([refreshModelGatewayStatus(), refreshImageGatewayStatus()]);
}

async function refreshModelGatewayStatus() {
  try {
    modelGatewayStatus = {
      ...(await getModelGatewayStatus()),
      checking: false
    };
  } catch (error) {
    modelGatewayStatus = {
      configured: false,
      checking: false,
      modelCandidates: ["minimax2.8", "minimax2.7"],
      lastProbe: {
        ok: false,
        error: error.message
      }
    };
  }
}

async function refreshImageGatewayStatus() {
  try {
    imageGatewayStatus = {
      ...(await getImageGatewayStatus()),
      checking: false
    };
  } catch (error) {
    imageGatewayStatus = {
      configured: false,
      checking: false,
      modelCandidates: ["image-01"],
      lastProbe: {
        ok: false,
        error: error.message
      }
    };
  }
}

async function loadGatewayStatuses() {
  await refreshGenerationGatewayStatus();
  render();
}

globalThis.addEventListener?.("hashchange", () => {
  activeStage = routeFromHash();
  contentPath = activeStage === "video" ? "video" : "graphic";
  render();
});

render();
loadGatewayStatuses();
