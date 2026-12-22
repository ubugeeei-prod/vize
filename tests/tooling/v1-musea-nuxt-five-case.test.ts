import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  MuseaBuild,
  MuseaObservation,
} from "../../tools/support/compat/v1/musea-five-case/expected.ts";
import {
  museaNuxtProduct,
  museaProduct,
} from "../../tools/support/compat/v1/musea-five-case/receipts.ts";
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

const attempt = (): ProjectCapture<MuseaObservation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: museaNuxtProduct.projects(),
});

void test("Musea's Nuxt layer seals five cases for every Vue it shows", () => {
  const bundles = projectBundles(museaNuxtProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    museaNuxtProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "musea-vue3.x/art-vue",
  ]);
  for (const receipt of receipts) assert.equal(receipt.museaIntegration, "nuxt");
  for (const project of museaNuxtProduct.projects()) {
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Musea Nuxt repair is the inverse of the malformed edit", () => {
  for (const { cases } of museaNuxtProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Musea Nuxt captures are rejected", () => {
  const built = (capture: ProjectCapture<MuseaObservation>, kind: number) =>
    capture.projects[0]!.cases[kind]!.rows[0]!.observed as MuseaBuild;
  const mutations: ((capture: ProjectCapture<MuseaObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    // The gallery without the layer: other links, other modules, a warning.
    (a) => (a.projects = museaProduct.projects().slice(1)),
    (a) => built(a, 0).output!.modules.shift(),
    (a) => (built(a, 0).output!.previews[0]!.mounted = built(a, 0).output!.previews[1]!.mounted),
    (a) => built(a, 2).output!.previews[0]!.warnings.push("Failed to resolve component: NuxtLink"),
    (a) => (built(a, 1).error = null),
    (a) => (built(a, 3).status = 200),
    (a) => (built(a, 4).status = 500),
  ];
  assert.throws(() => projectBundles(museaNuxtProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(museaNuxtProduct, context, binary, both), String(mutate));
  }
});
