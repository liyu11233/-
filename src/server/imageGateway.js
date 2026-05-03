export const defaultImageModelCandidates = ["image-01"];

export function createImageGateway({
  apiKey = process.env.MINIMAX_API_KEY,
  baseUrls = normalizeBaseUrls(process.env.MINIMAX_IMAGE_BASE_URL),
  fetchImpl = globalThis.fetch
} = {}) {
  return {
    status() {
      return {
        configured: Boolean(apiKey),
        baseUrls,
        modelCandidates: defaultImageModelCandidates
      };
    },

    async generate(input) {
      if (!apiKey) {
        return {
          ok: false,
          status: "missing-key",
          error: "本地生图网关未配置 MINIMAX_API_KEY。"
        };
      }

      const request = normalizeImageGenerationInput(input);
      const failures = [];

      for (const baseUrl of baseUrls) {
        const endpoint = `${baseUrl.replace(/\/$/, "")}/v1/image_generation`;
        const startedAt = Date.now();

        try {
          const response = await fetchImpl(endpoint, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({
              model: request.model,
              prompt: request.prompt,
              aspect_ratio: request.aspectRatio,
              response_format: "base64",
              n: request.n,
              prompt_optimizer: true
            })
          });
          const raw = await response.text();
          const json = parseJson(raw);

          if (!response.ok || json?.base_resp?.status_code > 0) {
            failures.push({
              baseUrl,
              status: response.status,
              error: extractError(json, raw)
            });
            continue;
          }

          const images = extractImages(json);

          if (images.length === 0) {
            failures.push({
              baseUrl,
              status: response.status,
              error: "MiniMax 未返回图片数据。"
            });
            continue;
          }

          return {
            ok: true,
            status: "ok",
            model: request.model,
            baseUrl,
            latencyMs: Date.now() - startedAt,
            images,
            metadata: json?.metadata ?? null
          };
        } catch (error) {
          failures.push({
            baseUrl,
            status: "network-error",
            error: error.message
          });
        }
      }

      return {
        ok: false,
        status: "all-image-endpoints-failed",
        error: "MiniMax image-01 未返回可用图片。",
        failures
      };
    }
  };
}

export function normalizeImageGenerationInput(input = {}) {
  const prompt = String(input.prompt ?? "").trim();

  if (!prompt) {
    throw new Error("生图提示词不能为空");
  }

  return {
    model: defaultImageModelCandidates.includes(input.model) ? input.model : "image-01",
    prompt: prompt.slice(0, 1500),
    aspectRatio: normalizeAspectRatio(input.aspectRatio),
    n: Math.max(1, Math.min(4, Number(input.n) || 1))
  };
}

function normalizeBaseUrls(value) {
  const configured = String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const defaults = ["https://api.minimaxi.com", "https://api.minimax.io"];

  return [...new Set([...configured, ...defaults])];
}

function normalizeAspectRatio(value) {
  const allowed = new Set(["1:1", "16:9", "4:3", "3:2", "2:3", "3:4", "9:16", "21:9"]);
  const ratio = String(value ?? "3:4").trim();

  return allowed.has(ratio) ? ratio : "3:4";
}

function extractImages(json) {
  const base64Images = json?.data?.image_base64;

  if (Array.isArray(base64Images)) {
    return base64Images.filter(Boolean).map((base64) => ({
      kind: "base64",
      mime: "image/jpeg",
      base64
    }));
  }

  const imageUrls = json?.data?.image_urls;

  if (Array.isArray(imageUrls)) {
    return imageUrls.filter(Boolean).map((url) => ({
      kind: "url",
      mime: "image/jpeg",
      url
    }));
  }

  return [];
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractError(json, raw) {
  if (json?.base_resp?.status_msg) {
    return json.base_resp.status_msg;
  }

  if (json?.error?.message) {
    return json.error.message;
  }

  if (json?.message) {
    return json.message;
  }

  return raw.slice(0, 600);
}
