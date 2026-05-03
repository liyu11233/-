import test from "node:test";
import assert from "node:assert/strict";
import {
  createXhsProfileModalTargets,
  isReadableXhsModalSnapshot,
  selectXhsChromePageTarget,
  selectXhsDetailPageTarget
} from "../src/domain/xhsCollectionPlan.js";

test("plans Xiaohongshu collection targets as profile modal clicks", () => {
  const targets = createXhsProfileModalTargets(
    [
      "https://www.xiaohongshu.com/explore/abc?xsec_token=1",
      "/discovery/item/def?source=webshare",
      "https://www.xiaohongshu.com/user/profile/123",
      "https://www.xiaohongshu.com/explore/abc?xsec_token=2"
    ],
    2
  );

  assert.deepEqual(targets, [
    {
      noteId: "abc",
      openMode: "profile-modal",
      ordinal: 1,
      url: "https://www.xiaohongshu.com/explore/abc?xsec_token=1"
    },
    {
      noteId: "def",
      openMode: "profile-modal",
      ordinal: 2,
      url: "https://www.xiaohongshu.com/discovery/item/def?source=webshare"
    }
  ]);
});

test("accepts only real Xiaohongshu detail modal snapshots as readable", () => {
  assert.equal(
    isReadableXhsModalSnapshot({
      hasDetailContainer: false,
      title: "100位调梦师卧室| 睡前仪式感/一些香香好物",
      body: "100位调梦师卧室 调梦师 4 终于能睡个好觉 调梦师 1 晚安计划"
    }),
    false
  );

  assert.equal(
    isReadableXhsModalSnapshot({
      hasDetailContainer: true,
      title: "新香入境 | 给每一个被温柔接住的夜晚",
      body: "枕边，三枚被妥帖安放的气息。#调梦师 #睡眠好物"
    }),
    true
  );
});

test("selects the profile page target before an already-open note detail page", () => {
  const selected = selectXhsChromePageTarget(
    [
      {
        type: "page",
        url: "https://www.xiaohongshu.com/explore/69d8aefa000000001d01c2cc?xsec_source=pc_user"
      },
      {
        type: "page",
        url: "https://www.xiaohongshu.com/user/profile/65c340df000000000903c84c?xsec_source=pc_note"
      }
    ],
    "https://www.xiaohongshu.com/user/profile/65c340df000000000903c84c?xsec_token=abc"
  );

  assert.equal(selected.url, "https://www.xiaohongshu.com/user/profile/65c340df000000000903c84c?xsec_source=pc_note");
});

test("selects a newly opened note detail page by note id", () => {
  const selected = selectXhsDetailPageTarget(
    [
      {
        type: "page",
        url: "https://www.xiaohongshu.com/user/profile/65c340df000000000903c84c"
      },
      {
        id: "detail-1",
        type: "page",
        url: "https://www.xiaohongshu.com/explore/697b9100000000001a0240c5?xsec_source=pc_user"
      }
    ],
    "697b9100000000001a0240c5"
  );

  assert.equal(selected.id, "detail-1");
});
