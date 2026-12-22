import assert from "node:assert/strict";
import { test } from "node:test";
import type { Nuxt2Served } from "../../tools/support/compat/v1/nuxt2-five-case/dev.ts";
import type {
  Nuxt2Build,
  Nuxt2Observation,
} from "../../tools/support/compat/v1/nuxt2-five-case/expected.ts";
import { NUXT2_VUE_FIXTURES } from "../../tools/support/compat/v1/nuxt2-five-case/plan.ts";
import { nuxt2Product } from "../../tools/support/compat/v1/nuxt2-five-case/receipts.ts";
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

const attempt = (): ProjectCapture<Nuxt2Observation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: nuxt2Product.projects(),
});

void test("Nuxt 2 seals five cases for every source kind it runs", () => {
  const bundles = projectBundles(nuxt2Product, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    nuxt2Product
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "nuxt-host-vdom-vue27/sfc-js",
    "nuxt-host-vdom-vue27/sfc-ts",
  ]);
  for (const project of nuxt2Product.projects()) {
    assert.ok(NUXT2_VUE_FIXTURES[project.vue], project.combination);
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Nuxt 2 repair is the inverse of the malformed edit", () => {
  for (const { cases } of nuxt2Product.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Nuxt 2 captures are rejected", () => {
  const row = (capture: ProjectCapture<Nuxt2Observation>, kind: number) =>
    capture.projects[0]!.cases[kind]!.rows[0]!;
  const mutations: ((capture: ProjectCapture<Nuxt2Observation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => (row(a, 0).observed as Nuxt2Build).bundles.pop(),
    (a) => (row(a, 0).observed as Nuxt2Build).bundles.reverse(),
    (a) => ((row(a, 0).observed as Nuxt2Build).page!.server = ""),
    (a) => (row(a, 0).observed as Nuxt2Build).page!.warnings.push("mismatch"),
    (a) => ((row(a, 0).observed as Nuxt2Build).lint.status = 1),
    (a) => ((row(a, 1).observed as Nuxt2Build).status = 0),
    (a) => (row(a, 1).observed as Nuxt2Build).bundles[0]!.errors.pop(),
    (a) => (row(a, 1).observed as Nuxt2Build).lint.findings.pop(),
    (a) => ((row(a, 1).observed as Nuxt2Build).lint.findings[1]!.range = "1:1"),
    (a) => (row(a, 3).observed as Nuxt2Served).compiled[0]!.errors.reverse(),
    (a) => (row(a, 3).observed as Nuxt2Served).compiled[0]!.errors.pop(),
    (a) => ((row(a, 4).observed as Nuxt2Served).html = ""),
    (a) => (row(a, 3).edit!.start += 1),
  ];
  assert.throws(() => projectBundles(nuxt2Product, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(nuxt2Product, context, binary, both), String(mutate));
  }
});
