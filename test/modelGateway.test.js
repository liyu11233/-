import test from "node:test";
import assert from "node:assert/strict";
import { createImageGateway, normalizeImageGenerationInput } from "../src/server/imageGateway.js";
import { createModelGateway, normalizeGenerationInput } from "../src/server/modelGateway.js";
import { createSpeechGateway, normalizeSpeechGenerationInput, prepareSpeechText } from "../src/server/speechGateway.js";

test("normalizes model generation input to Anthropic-compatible messages", () => {
  const input = normalizeGenerationInput({
    task: "graphic-note",
    prompt: "生成图文笔记",
    preferredModels: ["", "minimax2.8"]
  });

  assert.equal(input.task, "graphic-note");
  assert.deepEqual(input.preferredModels, ["minimax2.8"]);
  assert.equal(input.messages[0].role, "user");
  assert.deepEqual(input.messages[0].content, [{ type: "text", text: "生成图文笔记" }]);
});

test("uses minimax2.8 first, then falls back to minimax2.7", async () => {
  const calls = [];
  const gateway = createModelGateway({
    apiKey: "test-key",
    baseUrl: "https://api.example.com/anthropic",
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, headers: init.headers, body });

      if (body.model === "minimax2.8") {
        return new Response(JSON.stringify({ error: { message: "model unavailable" } }), { status: 503 });
      }

      return new Response(JSON.stringify({ content: [{ type: "text", text: "ok from 2.7" }] }), { status: 200 });
    }
  });

  const result = await gateway.generate({ prompt: "ping" });

  assert.equal(result.ok, true);
  assert.equal(result.model, "minimax2.7");
  assert.equal(result.text, "ok from 2.7");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://api.example.com/anthropic/v1/messages");
  assert.equal(calls[0].headers["x-api-key"], "test-key");
  assert.equal(calls[0].headers.authorization, "Bearer test-key");
});

test("reports missing local API key without making a network call", async () => {
  let called = false;
  const gateway = createModelGateway({
    apiKey: "",
    fetchImpl: async () => {
      called = true;
      return new Response("{}", { status: 200 });
    }
  });

  const result = await gateway.generate({ prompt: "ping" });

  assert.equal(result.ok, false);
  assert.equal(result.status, "missing-key");
  assert.equal(called, false);
});

test("normalizes MiniMax image generation input", () => {
  const input = normalizeImageGenerationInput({
    prompt: "生成封面",
    aspectRatio: "bad",
    n: 99
  });

  assert.equal(input.model, "image-01");
  assert.equal(input.aspectRatio, "3:4");
  assert.equal(input.n, 4);
});

test("calls MiniMax image-01 and extracts base64 image data", async () => {
  const calls = [];
  const gateway = createImageGateway({
    apiKey: "test-key",
    baseUrls: ["https://api.example.com"],
    fetchImpl: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });

      return new Response(
        JSON.stringify({
          data: {
            image_base64: ["aW1hZ2U="]
          },
          base_resp: {
            status_code: 0,
            status_msg: "success"
          }
        }),
        { status: 200 }
      );
    }
  });

  const result = await gateway.generate({ prompt: "cover", aspectRatio: "3:4" });

  assert.equal(result.ok, true);
  assert.equal(result.model, "image-01");
  assert.equal(calls[0].url, "https://api.example.com/v1/image_generation");
  assert.equal(calls[0].headers.authorization, "Bearer test-key");
  assert.equal(calls[0].body.response_format, "base64");
  assert.equal(result.images[0].base64, "aW1hZ2U=");
});

test("normalizes MiniMax speech input with natural pauses", () => {
  const input = normalizeSpeechGenerationInput({
    script: "睡前这几分钟，先慢下来。\n\n把晚安精油贴贴好。",
    speed: 9,
    pitch: -20
  });

  assert.equal(input.model, "speech-2.8-hd");
  assert.equal(input.voiceId, "Chinese (Mandarin)_Warm_Girl");
  assert.equal(input.speed, 2);
  assert.equal(input.pitch, -12);
  assert.match(input.text, /<#0\.28#>/);
  assert.match(input.text, /<#1\.05#>/);
});

test("calls MiniMax speech 2.8 and extracts mp3 hex audio", async () => {
  const calls = [];
  const gateway = createSpeechGateway({
    apiKey: "test-key",
    baseUrls: ["https://api.example.com"],
    fetchImpl: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });

      return new Response(
        JSON.stringify({
          data: {
            audio: Buffer.from("voice").toString("hex")
          },
          base_resp: {
            status_code: 0,
            status_msg: "success"
          }
        }),
        { status: 200 }
      );
    }
  });

  const result = await gateway.generate({ script: "睡前慢下来。", speed: 0.82 });

  assert.equal(result.ok, true);
  assert.equal(result.model, "speech-2.8-hd");
  assert.equal(result.provider, "minimax-speech");
  assert.equal(calls[0].url, "https://api.example.com/v1/t2a_v2");
  assert.equal(calls[0].headers.authorization, "Bearer test-key");
  assert.equal(calls[0].body.output_format, "hex");
  assert.equal(calls[0].body.audio_setting.format, "mp3");
  assert.equal(calls[0].body.voice_setting.voice_id, "Chinese (Mandarin)_Warm_Girl");
  assert.equal(calls[0].body.voice_modify.intensity, 0);
  assert.equal(result.audio.toString("utf8"), "voice");
});

test("prepares speech text without changing spoken words", () => {
  const text = prepareSpeechText("晚上很难睡着？先给自己一个固定动作。");

  assert.equal(text.replace(/<#\d+(?:\.\d+)#>/g, ""), "晚上很难睡着？先给自己一个固定动作。");
});
