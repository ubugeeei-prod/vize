import assert from "node:assert/strict";
import { test } from "node:test";
import {
  projectBundles,
  type ProjectCapture,
} from "../../tools/support/compat/v1/project-five-case-receipts.ts";
import { V1_TOPOLOGIES } from "../../tools/support/compat/v1/support-matrix.ts";
import {
  type ViteBuild,
  type ViteMalformed,
  type ViteObservation,
  type ViteRepaired,
} from "../../tools/support/compat/v1/vite-five-case/expected.ts";
import { codeFrame } from "../../tools/support/compat/v1/vite-five-case/frames.ts";
import {
  applyViteEdit,
  VITE_VUE_FIXTURES,
} from "../../tools/support/compat/v1/vite-five-case/plan.ts";
import { viteProduct } from "../../tools/support/compat/v1/vite-five-case/receipts.ts";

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

const attempt = (): ProjectCapture<ViteObservation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: viteProduct.projects(),
});

void test("Vite seals five cases for every source kind", () => {
  const bundles = projectBundles(viteProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    viteProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.equal(new Set(receipts.map((receipt) => receipt.combinationId)).size, 18);
  for (const project of viteProduct.projects()) {
    assert.ok(VITE_VUE_FIXTURES[project.vue], project.combination);
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the repair is the inverse of the malformed edit", () => {
  for (const { cases } of viteProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("a code frame points at the authored columns", () => {
  assert.deepEqual(codeFrame("a\r\nb\r\n  bad\r\nc\r\nd\r\ne", 8, 3), {
    line: 3,
    column: 2,
    frame: ["1  |  a", "2  |  b", "3  |    bad", "   |    ^^^", "4  |  c", "5  |  d"].join("\n"),
  });
});

void test("stale or identically corrupted Vite captures are rejected", () => {
  const vize = attempt().projects.findIndex((row) => row.combination === "vite-vdom-vue3/sfc-js");
  const built = (capture: ProjectCapture<ViteObservation>, kind: number) =>
    capture.projects[vize]!.cases[kind]!.rows[0]!.observed;
  const mutations: ((capture: ProjectCapture<ViteObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => (built(a, 0) as ViteBuild).output!.modules.reverse(),
    (a) => ((built(a, 0) as ViteBuild).output!.page.clicked = ""),
    (a) => ((built(a, 0) as ViteBuild).output!.css = "x"),
    (a) => ((built(a, 1) as ViteBuild).status = 0),
    (a) => ((built(a, 1) as ViteBuild).error = null),
    (a) => ((built(a, 3) as ViteMalformed).served.error!.loc!.column += 1),
    (a) => ((built(a, 3) as ViteMalformed).overlay = { type: "update" }),
    (a) => ((built(a, 4) as ViteRepaired).restored = false),
    (a) => (a.projects[0]!.cases[3]!.rows[0]!.edit!.start += 1),
  ];
  assert.throws(() => projectBundles(viteProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(viteProduct, context, binary, both), String(mutate));
  }
});
