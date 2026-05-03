export const defaultSpeechModelCandidates = ["speech-2.8-hd", "speech-2.8-turbo"];
export const defaultSpeechVoiceId = "Chinese (Mandarin)_Warm_Girl";

export function createSpeechGateway({
  apiKey = process.env.MINIMAX_API_KEY,
  baseUrls = normalizeBaseUrls(process.env.MINIMAX_TTS_BASE_URL || process.env.MINIMAX_SPEECH_BASE_URL),
  fetchImpl = globalThis.fetch
} = {}) {
  return {
    status() {
      return {
        configured: Boolean(apiKey),
        baseUrls,
        modelCandidates: defaultSpeechModelCandidates,
        voiceId: defaultSpeechVoiceId
      };
    },

    async generate(input = {}) {
      if (!apiKey) {
        return {
          ok: false,
          status: "missing-key",
          error: "本地语音网关未配置 MINIMAX_API_KEY。"
        };
      }

      const request = normalizeSpeechGenerationInput(input);
      const failures = [];

      for (const baseUrl of baseUrls) {
        const endpoint = `${baseUrl.replace(/\/$/, "")}/v1/t2a_v2`;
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
              text: request.text,
              stream: false,
              language_boost: "auto",
              output_format: "hex",
              voice_setting: {
                voice_id: request.voiceId,
                speed: request.speed,
                vol: request.volume,
                pitch: request.pitch
              },
              voice_modify: {
                pitch: request.pitch,
                intensity: 0,
                timbre: 0
              },
              audio_setting: {
                sample_rate: 32000,
                bitrate: 128000,
                format: "mp3",
                channel: 1
              }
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

          const audioHex = json?.data?.audio;

          if (!audioHex || typeof audioHex !== "string") {
            failures.push({
              baseUrl,
              status: response.status,
              error: "MiniMax 语音接口未返回音频。"
            });
            continue;
          }

          return {
            ok: true,
            status: "ok",
            provider: "minimax-speech",
            model: request.model,
            baseUrl,
            voiceId: request.voiceId,
            latencyMs: Date.now() - startedAt,
            audio: Buffer.from(audioHex, "hex"),
            mime: "audio/mpeg",
            extension: "mp3",
            speakingText: request.text,
            metadata: {
              traceId: json?.trace_id ?? "",
              extraInfo: json?.extra_info ?? null
            }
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
        status: "all-speech-endpoints-failed",
        error: "MiniMax Speech 2.8 未返回可用音频。",
        failures
      };
    }
  };
}

export function normalizeSpeechGenerationInput(input = {}) {
  const script = String(input.script ?? input.text ?? "").trim();

  if (!script) {
    throw new Error("口播稿不能为空");
  }

  return {
    model: normalizeModel(input.model),
    voiceId: String(input.voiceId ?? input.voice_id ?? defaultSpeechVoiceId).trim() || defaultSpeechVoiceId,
    speed: clampNumber(input.speed, 0.5, 2, 0.82),
    volume: clampNumber(input.volume ?? input.vol, 0.1, 10, 1),
    pitch: clampNumber(input.pitch, -12, 12, -1),
    text: prepareSpeechText(script).slice(0, 10_000)
  };
}

export function prepareSpeechText(script) {
  const clean = String(script ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!clean) {
    return "";
  }

  return clean
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) =>
      paragraph
        .replace(/([。；;])\s*/gu, "$1<#0.62#>")
        .replace(/([！？!?])\s*/gu, "$1<#0.78#>")
        .replace(/([，、])\s*/gu, "$1<#0.28#>")
        .replace(/：\s*/gu, "：<#0.36#>")
        .replace(/(<#\d+(?:\.\d+)#>)+$/u, "")
    )
    .join("<#1.05#>");
}

function normalizeModel(value) {
  const model = String(value ?? "").trim();
  return defaultSpeechModelCandidates.includes(model) ? model : "speech-2.8-hd";
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return fallback;
  }

  return Math.max(min, Math.min(max, number));
}

function normalizeBaseUrls(value) {
  const configured = String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const defaults = ["https://api.minimax.io", "https://api.minimaxi.com"];

  return [...new Set([...configured, ...defaults])];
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
