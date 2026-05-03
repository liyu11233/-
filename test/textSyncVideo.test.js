import test from "node:test";
import assert from "node:assert/strict";
import { createTextSyncVideoSpec, normalizeForVerification } from "../src/domain/textSyncVideo.js";

test("creates full text sync video spec without dropping script text", () => {
  const script = "你不是睡不着，你是睡前大脑还没关机。\n先把睡前动作减到一个。";
  const spec = createTextSyncVideoSpec({ script, title: "测试视频", seed: 42 });

  assert.equal(spec.kind, "text-sync-video-v1");
  assert.equal(spec.verification.normalizedEqual, true);
  assert.equal(normalizeForVerification(spec.verification.screenText), normalizeForVerification(script));
  assert.ok(spec.segments.length >= 2);
  assert.ok(spec.totalDurationMs > 0);
});

test("splits long script into safe screen segments", () => {
  const spec = createTextSyncVideoSpec({
    script: "这是一段非常长的口播文字，用来确认系统会自动分屏显示，但是不能删掉任何一个字，也不能改写任何一个字。",
    seed: 7
  });

  assert.ok(spec.segments.length > 1);
  assert.equal(spec.verification.normalizedEqual, true);
});

test("keeps punctuation attached to the previous screen chunk", () => {
  const spec = createTextSyncVideoSpec({
    script: "我最看重的是简单有效，但是睡前使用的时候，也要尽量让动作保持轻一点，不要给自己增加新的压力。",
    seed: 9
  });

  assert.equal(spec.verification.normalizedEqual, true);
  assert.equal(spec.segments.some((segment) => /^[，。！？!?；;、：:,.]/u.test(segment.text)), false);
});
