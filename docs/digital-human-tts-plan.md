# 数字人口播生成方案

生成日期：2026-04-24
状态：PENDING_APPROVAL
硬件约束：MacBook Air M2 / 16GB RAM

## 1. CEO Review

### 1.1 决策摘要

当前机器适合承担内容生产工作台、口播稿生成、轻量 TTS 试听和任务编排，不适合本地承担 CUDA 依赖的数字人口型驱动与视频合成。第一阶段采用“本地预览 + 云端生成”的方案：

1. 本地工作台继续生成视频素材包。
2. 新增 TTS 预览配置，用于快速试听口播稿。
3. 新增数字人服务配置，默认面向 Duix-Avatar 的云端或局域网部署。
4. 视频成品包从单纯兜底下载，升级为可提交、可轮询、可失败兜底的任务。

### 1.2 用户核心路径

1. 用户在“视频笔记”里生成视频素材包。
2. 用户确认口播稿。
3. 用户选择数字人模式与服务配置。
4. 系统提交口播稿或音频给 TTS 服务。
5. 系统把音频 URL 和数字人模板视频 URL 提交到 Duix-Avatar 视频合成服务。
6. 用户在界面看到任务状态、当前步骤、外部任务 ID、结果链接或错误提示。
7. 如果外部服务不可用，系统保留素材包下载，不阻塞人工制作。

### 1.3 产品价值

这次改动的核心不是“立刻让 Mac 本地生成数字人视频”，而是把当前视频素材包变成可接真实生产服务的任务编排层。只要接口和状态模型稳定，未来可以替换 TTS、替换 Duix、增加云 GPU 队列，而不重写内容生产工作流。

### 1.4 Edge Cases

1. 用户没有配置任何数字人服务。
2. TTS 服务可用，但视频合成服务不可用。
3. Duix 任务提交成功，但轮询超时。
4. 云端返回的视频 URL 为空或不可访问。
5. 口播稿含敏感词或禁用表达，需要继续保留生成前检查。
6. 用户只想下载素材包，不想提交外部服务。
7. 服务部署在局域网，浏览器跨域或端口不可达。
8. 同一素材包重复提交，需要保留多次尝试记录。

## 2. Eng Review

### 2.1 架构方向

新增一个本地浏览器侧的 Provider Adapter，不在第一阶段引入复杂后端。原因是当前项目已经是 localStorage + 静态前端 + 轻量本地脚本的架构；保持同一形态可以小步落地。

第一阶段只做 HTTP API 编排：

```text
src/main.js
  UI 表单、按钮、状态渲染、提交/轮询动作

src/domain/videoPackage.js
  视频成品包数据结构、Duix 任务占位状态、兜底文件

src/services/digitalHumanClient.js
  TTS 请求、视频任务提交、任务查询

src/domain/workspace.js
  保存数字人服务配置、更新视频成品包任务状态
```

### 2.2 数据模型

工作区新增：

```js
digitalHumanSettings: {
  ttsEndpoint: "",
  videoSubmitEndpoint: "",
  videoQueryEndpoint: "",
  voiceId: "",
  avatarVideoUrl: "",
  enabled: false
}
```

视频成品包新增或扩展：

```js
providerJob: {
  provider: "duix-avatar" | "local-fallback",
  status: "fallback-ready" | "ready" | "submitting" | "submitted" | "rendering" | "done" | "error",
  currentStep: "",
  externalJobId: "",
  audioUrl: "",
  videoUrl: "",
  errorMessage: "",
  retryCount: 0,
  updatedAt: ""
}
```

### 2.3 UI 改动

1. 在“视频成品包”区域增加“数字人服务配置”面板。
2. 表单提供 TTS endpoint、视频提交 endpoint、查询 endpoint、voiceId、数字人模板视频 URL。
3. 成品包卡片增加：
   - 提交数字人任务
   - 查询任务进度
   - 打开结果视频链接
   - 失败原因
4. 没有配置时保持现有本地兜底下载体验。

### 2.4 验证计划

1. 单元测试：扩展 `test/videoPackage.test.js`，覆盖 Duix 状态结构与配置缺省值。
2. 构建验证：运行 `npm run build`。
3. 残留检查：检查 `console.log` 和 TODO/FIXME/HACK/XXX。
4. 手动验证：启动 `npm run dev`，进入视频页确认空状态、配置表单、成品包操作按钮都可见且有反馈。

### 2.5 第一阶段不做

1. 不在 MacBook Air M2 本机部署 Duix-Avatar。
2. 不内置 MimikaStudio 调用脚本，只预留本地 TTS/HTTP endpoint。
3. 不做真实文件上传和对象存储。
4. 不做自动发布到小红书或视频号。
5. 不做云 GPU 服务器自动开关机。

## 3. 实施任务清单

1. 增加数字人设置的数据结构和保存函数。
2. 增加 `digitalHumanClient` 服务层。
3. 扩展视频成品包 domain，让 Duix 任务状态成为一等数据。
4. 扩展视频页 UI，加入配置、提交、查询、结果展示。
5. 增加/更新测试。
6. 构建与残留检查。

## 4. 方案确认问题

以上方案是否通过？通过后我会开始编码执行。
