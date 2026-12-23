import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorObservation } from "../../tools/support/compat/v1/musea-editor-five-case/expected.ts";
import { museaEditorProduct } from "../../tools/support/compat/v1/musea-editor-five-case/receipts.ts";
import {
  projectBundles,
  type ProjectCapture,
} from "../../tools/support/compat/v1/project-five-case-receipts.ts";
import { V1_TOPOLOGIES } from "../../tools/support/compat/v1/support-matrix.ts";
import { applyViteEdit } from "../../tools/support/compat/v1/vite-five-case/plan.ts";

const context = {
  platform: "linux",
  architecture: "x64",
  sourceKind: "sfc-js",
  candidate: "a".repeat(40),
  run: 81,
  runAttempt: 1,
  job: "compiler",
  fixtureSha256: "b".repeat(64),
  dependencySha256: "c".repeat(64),
  binarySha256: "d".repeat(64),
  buildToken: "e".repeat(32),
  runtimeNode: "v24.14.0",
} as const;
const binary = "/checkout/npm/native/vize-vitrine.linux-x64-gnu.node";

const attempt = (): ProjectCapture<EditorObservation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: museaEditorProduct.projects(),
});

void test("VS Code seals five cases for every Vue it shows", () => {
  const bundles = projectBundles(museaEditorProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    museaEditorProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "musea-vue3.x/art-vue",
  ]);
  for (const receipt of receipts) assert.equal(receipt.museaIntegration, "vscode-art");
  for (const project of museaEditorProduct.projects()) {
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Musea editor repair is the inverse of the malformed edit", () => {
  for (const { cases } of museaEditorProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Musea editor captures are rejected", () => {
  const seen = (capture: ProjectCapture<EditorObservation>, kind: number) =>
    capture.projects[0]!.cases[kind]!.rows[0]!;
  const mutations: ((capture: ProjectCapture<EditorObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => (seen(a, 0).observed.status = 1),
    // Without the extension an art file is plain text or Vue.
    (a) => (seen(a, 0).observed.language = "vue"),
    (a) => (seen(a, 0).observed.tokens = []),
    (a) => (seen(a, 0).observed.tokens[1]![1] = "entity.name.tag.html"),
    (a) => (seen(a, 0).observed.parsed = seen(a, 2).observed.parsed),
    (a) => seen(a, 0).observed.diagnostics.push("Cannot find module"),
    (a) => (seen(a, 1).observed.parsed = seen(a, 0).observed.parsed),
    (a) => (seen(a, 3).observed.tokens = seen(a, 0).observed.tokens),
    (a) => (seen(a, 4).observed = seen(a, 3).observed),
    (a) => (seen(a, 3).edit!.start += 1),
  ];
  assert.throws(() => projectBundles(museaEditorProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(museaEditorProduct, context, binary, both), String(mutate));
  }
});
