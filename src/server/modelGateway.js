export const defaultModelCandidates = ["minimax2.8", "minimax2.7"];

export function createModelGateway({
  apiKey = process.env.MINIMAX_API_KEY,
  baseUrl = process.env.MINIMAX_BASE_URL || "https://api.minimaxi.com/anthropic",
  fetchImpl = globalThis.fetch
} = {}) {
  return {
    status() {
      return {
        configured: Boolean(apiKey),
        baseUrl,
        modelCandidates: defaultModelCandidates
      };
    },

    async generate(input) {
      if (!apiKey) {
        return {
          ok: false,
          status: "missing-key",
          error: "本地模型网关未配置 MINIMAX_API_KEY。"
        };
      }

      const request = normalizeGenerationInput(input);
      const endpoint = `${baseUrl.replace(/\/$/, "")}/v1/messages`;
      const failures = [];

      for (const model of request.preferredModels) {
        const startedAt = Date.now();
        try {
          const response = await fetchImpl(endpoint, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "anthropic-version": "2023-06-01",
              "x-api-key": apiKey,
              authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model,
              max_tokens: request.maxTokens,
              system: request.system,
              messages: request.messages
            })
          });

          const raw = await response.text();
          const json = parseJson(raw);

          if (!response.ok) {
            failures.push({
              model,
              status: response.status,
              error: extractError(json, raw)
            });
            continue;
          }

          return {
            ok: true,
            status: "ok",
            model,
            latencyMs: Date.now() - startedAt,
            text: extractAnthropicText(json),
            raw: json
          };
        } catch (error) {
          failures.push({
            model,
            status: "network-error",
            error: error.message
          });
        }
      }

      return {
        ok: false,
        status: "all-models-failed",
        error: "minimax2.8 和 minimax2.7 都未返回可用结果。",
        failures
      };
    }
  };
}

export function normalizeGenerationInput(input = {}) {
  const prompt = typeof input.prompt === "string" ? input.prompt.trim() : "";
  const messages = Array.isArray(input.messages) && input.messages.length > 0 ? input.messages : [{ role: "user", content: prompt }];

  return {
    task: String(input.task ?? "general"),
    preferredModels: normalizeModels(input.preferredModels),
    maxTokens: Number(input.maxTokens) > 0 ? Number(input.maxTokens) : 1200,
    system:
      typeof input.system === "string" && input.system.trim()
        ? input.system.trim()
        : "你是一个内容生产工具里的多模态大模型网关。请输出结构清晰、可直接使用的中文内容。",
    messages: messages.map(normalizeMessage)
  };
}

function normalizeModels(value) {
  const models = Array.isArray(value) ? value : defaultModelCandidates;
  const normalized = models.map((model) => String(model ?? "").trim()).filter(Boolean);

  return normalized.length > 0 ? normalized : defaultModelCandidates;
}

function normalizeMessage(message) {
  const role = message.role === "assistant" ? "assistant" : "user";
  const content = Array.isArray(message.content)
    ? message.content.map(normalizeContentBlock)
    : [{ type: "text", text: String(message.content ?? "") }];

  return { role, content };
}

function normalizeContentBlock(block) {
  if (block?.type === "image" && block.source) {
    return {
      type: "image",
      source: block.source
    };
  }

  return {
    type: "text",
    text: String(block?.text ?? block ?? "")
  };
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractAnthropicText(json) {
  if (!json) {
    return "";
  }

  if (typeof json.text === "string") {
    return json.text;
  }

  if (typeof json.content === "string") {
    return json.content;
  }

  if (Array.isArray(json.content)) {
    return json.content
      .map((block) => {
        if (typeof block === "string") {
          return block;
        }

        return block?.text ?? "";
      })
      .filter(Boolean)
      .join("\n");
  }

  return "";
}

function extractError(json, raw) {
  if (json?.error?.message) {
    return json.error.message;
  }

  if (json?.message) {
    return json.message;
  }

  return raw.slice(0, 600);
}
