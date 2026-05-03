import test from "node:test";
import assert from "node:assert/strict";
import {
  addBenchmarkAccount,
  addContentSamples,
  addGraphicPackage,
  addMethodology,
  addProductProfile,
  addVideoFinishedPackage,
  addVideoMaterialPackage,
  createWorkspace,
  updateFormDraft
} from "../src/domain/workspace.js";

test("creates an empty M1 workspace with all core collections", () => {
  const workspace = createWorkspace();

  assert.deepEqual(Object.keys(workspace).sort(), [
    "accounts",
    "formDrafts",
    "generationBriefs",
    "graphicPackages",
    "methodologies",
    "products",
    "samples",
    "updatedAt",
    "videoFinishedPackages",
    "videoMaterialPackages"
  ]);
  assert.equal(workspace.products.length, 0);
  assert.equal(workspace.methodologies.length, 0);
});

test("adds M1 entities without mutating the previous workspace", () => {
  const workspace = createWorkspace();

  const withProduct = addProductProfile(workspace, { id: "product-1", standard: { name: "星空香薰灯" } });
  const withAccount = addBenchmarkAccount(withProduct, {
    id: "account-1",
    platform: "xiaohongshu",
    handle: "账号 A"
  });
  const withSamples = addContentSamples(withAccount, [
    { id: "sample-1", accountId: "account-1", title: "标题 A" },
    { id: "sample-1", accountId: "account-1", title: "标题 A 更新" }
  ]);
  const withMethodology = addMethodology(withSamples, { id: "method-1", title: "账号 A 方法论" });
  const withGraphicPackage = addGraphicPackage(withMethodology, { id: "graphic-1", selectedTitle: "标题候选" });
  const withVideoMaterialPackage = addVideoMaterialPackage(withGraphicPackage, { id: "video-material-1", title: "口播素材" });
  const withVideoFinishedPackage = addVideoFinishedPackage(withVideoMaterialPackage, { id: "video-finished-1", title: "视频成品" });

  assert.equal(workspace.products.length, 0);
  assert.equal(withProduct.products.length, 1);
  assert.equal(withAccount.accounts.length, 1);
  assert.equal(withSamples.samples.length, 1);
  assert.equal(withSamples.samples[0].title, "标题 A 更新");
  assert.equal(withMethodology.methodologies.length, 1);
  assert.equal(withGraphicPackage.graphicPackages.length, 1);
  assert.equal(withVideoMaterialPackage.videoMaterialPackages.length, 1);
  assert.equal(withVideoFinishedPackage.videoFinishedPackages.length, 1);
});

test("persists form drafts without mutating the previous workspace", () => {
  const workspace = createWorkspace();
  const next = updateFormDraft(workspace, "product", { name: "晚安精油贴" });

  assert.deepEqual(workspace.formDrafts, {});
  assert.equal(next.formDrafts.product.name, "晚安精油贴");
});
