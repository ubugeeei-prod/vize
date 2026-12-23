import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type NuxtBuild,
  type NuxtMalformed,
  type NuxtObservation,
  type NuxtRepaired,
} from "../../tools/support/compat/v1/nuxt-five-case/expected.ts";
import { NUXT_VUE_FIXTURES } from "../../tools/support/compat/v1/nuxt-five-case/plan.ts";
import { nuxtProduct } from "../../tools/support/compat/v1/nuxt-five-case/receipts.ts";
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

const attempt = (): ProjectCapture<NuxtObservation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: nuxtProduct.projects(),
});

void test("Nuxt seals five cases for every source kind it runs", () => {
  const bundles = projectBundles(nuxtProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    nuxtProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "nuxt-vapor-vue36/sfc-js",
    "nuxt-vapor-vue36/sfc-ts",
    "nuxt-vdom-vue3/sfc-js",
    "nuxt-vdom-vue3/sfc-ts",
  ]);
  for (const project of nuxtProduct.projects()) {
    assert.ok(NUXT_VUE_FIXTURES[project.vue], project.combination);
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Nuxt repair is the inverse of the malformed edit", () => {
  for (const { cases } of nuxtProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Nuxt captures are rejected", () => {
  const row = (capture: ProjectCapture<NuxtObservation>, kind: number) =>
    capture.projects[0]!.cases[kind]!.rows[0]!;
  const mutations: ((capture: ProjectCapture<NuxtObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => (row(a, 0).observed as NuxtBuild).output!.bundles.pop(),
    (a) => (row(a, 0).observed as NuxtBuild).output!.bundles[1]!.modules.reverse(),
    (a) => ((row(a, 0).observed as NuxtBuild).output!.page.server = ""),
    (a) => (row(a, 0).observed as NuxtBuild).output!.page.warnings.push("mismatch"),
    (a) => ((row(a, 1).observed as NuxtBuild).status = 0),
    (a) => ((row(a, 1).observed as NuxtBuild).error = null),
    (a) => ((row(a, 3).observed as NuxtMalformed).module.status = 200),
    (a) => ((row(a, 3).observed as NuxtMalformed).report = ""),
    (a) => ((row(a, 4).observed as NuxtRepaired).restored = false),
    (a) => (row(a, 3).edit!.start += 1),
  ];
  assert.throws(() => projectBundles(nuxtProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(nuxtProduct, context, binary, both), String(mutate));
  }
});
