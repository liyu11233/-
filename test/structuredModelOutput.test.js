import test from "node:test";
import assert from "node:assert/strict";
import { listFromValue, parseStructuredModelOutput } from "../src/domain/structuredModelOutput.js";

test("parses json wrapped in markdown fences", () => {
  const parsed = parseStructuredModelOutput('```json\n{"title":"晚安"}\n```');

  assert.equal(parsed.title, "晚安");
});

test("extracts the first json object from explanatory text", () => {
  const parsed = parseStructuredModelOutput('下面是结果：\n{"tags":["睡眠","晚安"]}\n请使用。');

  assert.deepEqual(parsed.tags, ["睡眠", "晚安"]);
});

test("normalizes comma and newline separated lists", () => {
  assert.deepEqual(listFromValue("睡眠, 晚安\n精油贴"), ["睡眠", "晚安", "精油贴"]);
});
