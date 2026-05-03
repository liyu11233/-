import test from "node:test";
import assert from "node:assert/strict";
import { normalizeXhsAutoImportSamples } from "../src/domain/xhsAutoImport.js";

const account = {
  id: "account-1",
  platform: "xiaohongshu"
};

test("normalizes valid auto-collected samples for the selected benchmark account", () => {
  const result = normalizeXhsAutoImportSamples(
    {
      samples: [
        {
          id: "xhs-abc",
          title: "照顾自己 从睡个好觉开始",
          body: "睡前 20 分钟，先让房间安静下来。",
          publishedAt: "2026-04-18T12:00:00+08:00",
          source: "xhs-auto-collector",
          metrics: { likes: 12000, comments: 88, saves: 340, shares: 12, views: 900000 },
          assets: [{ type: "source-url", url: "https://www.xiaohongshu.com/explore/abc" }],
          tags: ["睡前仪式"]
        }
      ]
    },
    account,
    { makeId: () => "sample-generated" }
  );

  assert.equal(result.samples.length, 1);
  assert.equal(result.samples[0].id, "xhs-abc");
  assert.equal(result.samples[0].accountId, "account-1");
  assert.equal(result.samples[0].platform, "xiaohongshu");
  assert.equal(result.samples[0].metrics.likes, 12000);
  assert.equal(result.samples[0].metrics.views, 900000);
  assert.deepEqual(result.warnings, []);
});

test("filters blocked Xiaohongshu note pages from old auto-collector JSON", () => {
  const result = normalizeXhsAutoImportSamples(
    {
      samples: [
        {
          title: "小红书 - 你访问的页面不见了",
          body: "当前笔记暂时无法浏览 请打开小红书App扫码查看",
          assets: [
            {
              type: "source-url",
              url: "https://www.xiaohongshu.com/404?error_msg=%E5%BD%93%E5%89%8D%E7%AC%94%E8%AE%B0%E6%9A%82%E6%97%B6%E6%97%A0%E6%B3%95%E6%B5%8F%E8%A7%88"
            }
          ]
        }
      ]
    },
    account,
    { makeId: () => "sample-generated" }
  );

  assert.equal(result.samples.length, 0);
  assert.deepEqual(result.warnings, ["第 1 条是小红书不可浏览页，已跳过"]);
});
