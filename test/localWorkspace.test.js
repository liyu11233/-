import test from "node:test";
import assert from "node:assert/strict";
import { loadWorkspace, resetWorkspace, saveWorkspace } from "../src/storage/localWorkspace.js";

test("migrates old methodology versions with remix prompt fields", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key)
  };

  saveWorkspace({
    methodologies: [
      {
        id: "method-old",
        title: "旧方法论",
        versions: [
          {
            version: 1,
            summary: "旧总结",
            keywords: ["睡前"],
            titlePatterns: [],
            contentStructures: [],
            explosiveReasons: [],
            differentiators: [],
            sourceSampleIds: []
          }
        ]
      }
    ]
  });

  const workspace = loadWorkspace();
  const version = workspace.methodologies[0].versions[0];

  assert.match(version.remixPrompt, /旧方法论/);
  assert.equal(version.videoScriptFramework.opening, "一句话点中用户痛点或提出反常识判断");
  assert.deepEqual(version.sourceVideoInsights, []);
  assert.match(version.methodologyRecipe.mechanisms[0], /爆款机制/);
  assert.match(version.remixPrompt, /证据链与爆款机制/);

  resetWorkspace();
  delete globalThis.localStorage;
});
