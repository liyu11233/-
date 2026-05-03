import test from "node:test";
import assert from "node:assert/strict";
import {
  isBlockedXhsNotePage,
  normalizeCollectedNote,
  parseMetricText,
  pickXhsNoteLinks
} from "../src/domain/xhsCollectedNote.js";

test("normalizes collected Xiaohongshu note data into a content sample", () => {
  const sample = normalizeCollectedNote({
    platform: "xiaohongshu",
    accountId: "account-1",
    url: "https://www.xiaohongshu.com/explore/abc",
    title: "照顾自己 从睡个好觉开始",
    body: "睡前 20 分钟，先让房间安静下来。#睡前仪式 #晚安好物",
    dateText: "04-18",
    metricText: "播放 5.6万 点赞 1.2万 收藏 340 评论 88 转发 12",
    fallbackYear: 2026
  });

  assert.equal(sample.title, "照顾自己 从睡个好觉开始");
  assert.equal(sample.publishedAt, "2026-04-18T12:00:00+08:00");
  assert.equal(sample.metrics.likes, 12000);
  assert.equal(sample.metrics.views, 56000);
  assert.equal(sample.metrics.saves, 340);
  assert.equal(sample.metrics.comments, 88);
  assert.equal(sample.metrics.shares, 12);
  assert.deepEqual(sample.tags, ["睡前仪式", "晚安好物"]);
  assert.equal(sample.source, "xhs-auto-collector");
});

test("parses Chinese compact metric numbers", () => {
  assert.equal(parseMetricText("2.3万"), 23000);
  assert.equal(parseMetricText("1,204"), 1204);
  assert.equal(parseMetricText("530"), 530);
  assert.equal(parseMetricText(""), 0);
});

test("picks unique Xiaohongshu note links from anchor payloads", () => {
  const links = pickXhsNoteLinks([
    "https://www.xiaohongshu.com/explore/abc?xsec_token=1",
    "/discovery/item/def?source=webshare",
    "https://www.xiaohongshu.com/user/profile/123",
    "https://www.xiaohongshu.com/explore/abc?xsec_token=2"
  ]);

  assert.deepEqual(links, [
    "https://www.xiaohongshu.com/explore/abc?xsec_token=1",
    "https://www.xiaohongshu.com/discovery/item/def?source=webshare"
  ]);
});

test("detects Xiaohongshu blocked note pages before saving samples", () => {
  assert.equal(
    isBlockedXhsNotePage({
      url: "https://www.xiaohongshu.com/404?error_msg=%E5%BD%93%E5%89%8D%E7%AC%94%E8%AE%B0%E6%9A%82%E6%97%B6%E6%97%A0%E6%B3%95%E6%B5%8F%E8%A7%88",
      title: "小红书 - 你访问的页面不见了",
      body: "当前笔记暂时无法浏览 请打开小红书App扫码查看"
    }),
    true
  );
  assert.equal(
    isBlockedXhsNotePage({
      url: "https://www.xiaohongshu.com/explore/abc",
      title: "照顾自己 从睡个好觉开始",
      body: "睡前 20 分钟，先让房间安静下来。"
    }),
    false
  );
});
