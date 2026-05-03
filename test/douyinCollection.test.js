import test from "node:test";
import assert from "node:assert/strict";
import { buildDouyinSearchUrl, createDouyinVideoTargets, isDouyinPlatform } from "../src/domain/douyinCollection.js";

test("builds a Douyin keyword search URL automatically", () => {
  assert.equal(
    buildDouyinSearchUrl("睡眠贴"),
    "https://www.douyin.com/search/%E7%9D%A1%E7%9C%A0%E8%B4%B4?type=video"
  );
});

test("picks unique Douyin video targets from page anchors", () => {
  const targets = createDouyinVideoTargets(
    [
      "https://www.douyin.com/video/123?previous_page=search",
      "/video/456",
      "https://www.douyin.com/user/abc",
      "https://www.douyin.com/video/123?duplicate=true"
    ],
    10
  );

  assert.deepEqual(
    targets.map((target) => target.videoId),
    ["123", "456"]
  );
  assert.equal(targets[1].url, "https://www.douyin.com/video/456");
});

test("identifies the Douyin platform", () => {
  assert.equal(isDouyinPlatform("douyin"), true);
  assert.equal(isDouyinPlatform("xiaohongshu"), false);
});
