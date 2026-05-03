import test from "node:test";
import assert from "node:assert/strict";
import { parseXiaohongshuClipboard } from "../src/domain/xiaohongshuImport.js";

test("parses labeled Xiaohongshu note blocks into content samples", () => {
  const result = parseXiaohongshuClipboard({
    rawText: `
标题：要睡着 先让脑子静下来
正文：睡前不是立刻逼自己入睡，而是先让房间和呼吸慢下来。
日期：2026-04-12
点赞：1288
评论：93
收藏：541
转发：27
标签：睡前仪式, 松弛感, 香氛

标题：被温柔香气一键关机的夜晚
正文：把晚安动作变简单，贴上之后就别再和白天较劲。
日期：04-08
点赞：2.1万
评论：318
收藏：1,204
转发：86
标签：助眠好物 #卧室氛围 #晚安
`,
    accountId: "account-1",
    platform: "xiaohongshu",
    fallbackYear: 2026
  });

  assert.equal(result.samples.length, 2);
  assert.equal(result.samples[0].title, "要睡着 先让脑子静下来");
  assert.equal(result.samples[0].publishedAt, "2026-04-12T12:00:00+08:00");
  assert.equal(result.samples[1].metrics.likes, 21000);
  assert.deepEqual(result.samples[1].tags, ["助眠好物", "卧室氛围", "晚安"]);
  assert.deepEqual(result.warnings, []);
});

test("parses compact copied text and reports incomplete blocks", () => {
  const result = parseXiaohongshuClipboard({
    rawText: `
好梦搭子 | @周雨彤同款晚安仪式感
睡前仪式感不是复杂，是让身体收到休息信号。
点赞 630 评论 41 收藏 205 转发 12
#睡前仪式 #晚安好物
---
只有标题没有正文
点赞 10
`,
    accountId: "account-1",
    platform: "xiaohongshu",
    fallbackYear: 2026
  });

  assert.equal(result.samples.length, 1);
  assert.equal(result.samples[0].title, "好梦搭子 | @周雨彤同款晚安仪式感");
  assert.equal(result.samples[0].metrics.comments, 41);
  assert.deepEqual(result.samples[0].tags, ["睡前仪式", "晚安好物"]);
  assert.match(result.warnings[0], /第 2 段缺少正文/);
});

test("reports a specific warning for Xiaohongshu share link text without note body", () => {
  const result = parseXiaohongshuClipboard({
    rawText:
      "58【照顾自己 从睡个好觉开始·调梦师 | 小红书 - 你的生活兴趣社区】😆 9jj6RDwH5AXovmb 😆 https://www.xiaohongshu.com/discovery/item/69e203e2000000021006fbd?source=webshare",
    accountId: "account-1",
    platform: "xiaohongshu",
    fallbackYear: 2026
  });

  assert.equal(result.samples.length, 0);
  assert.match(result.warnings[0], /检测到分享链接/);
  assert.match(result.warnings[0], /需要打开笔记详情页复制正文/);
});
