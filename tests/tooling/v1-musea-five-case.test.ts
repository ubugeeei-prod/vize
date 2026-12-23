import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type MuseaBuild,
  type MuseaMalformed,
  type MuseaObservation,
  type MuseaRepaired,
} from "../../tools/support/compat/v1/musea-five-case/expected.ts";
import { museaProduct } from "../../tools/support/compat/v1/musea-five-case/receipts.ts";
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
  projects: museaProduct.projects(),
});

void test("Musea seals five cases for every Vue it shows", () => {
  const bundles = projectBundles(museaProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    museaProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "musea-vue2.7/art-vue",
    "musea-vue3.x/art-vue",
  ]);
  // Vue 3 also needs Nuxt, MCP and the editor before its selectors count.
  for (const receipt of receipts)
    assert.equal(
      receipt.museaIntegration,
      receipt.combinationId === "musea-vue3.x/art-vue" ? "vite-gallery" : undefined,
    );
  for (const project of museaProduct.projects()) {
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Musea repair is the inverse of the malformed edit", () => {
  for (const { cases } of museaProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Musea captures are rejected", () => {
  const row = (capture: ProjectCapture<MuseaObservation>, kind: number, project = 1) =>
    capture.projects[project]!.cases[kind]!.rows[0]!;
  const output = (capture: ProjectCapture<MuseaObservation>) =>
    (row(capture, 0).observed as MuseaBuild).output!;
  const malformed = (capture: ProjectCapture<MuseaObservation>, project = 1) =>
    row(capture, 3, project).observed as MuseaMalformed;
  const mutations: ((capture: ProjectCapture<MuseaObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => output(a).previews.pop(),
    (a) => output(a).modules.reverse(),
    (a) => (output(a).previews[0]!.color = null),
    (a) => (output(a).previews[0]!.clicked = output(a).previews[0]!.mounted),
    (a) => output(a).previews[0]!.warnings.push("failed to mount"),
    (a) => ((row(a, 1).observed as MuseaBuild).status = 0),
    (a) => ((row(a, 1).observed as MuseaBuild).error = null),
    (a) => (malformed(a).status = 200),
    (a) => (malformed(a).overlay = null),
    (a) => (malformed(a, 0).terminal = []),
    (a) => (malformed(a, 0).kept = false),
    (a) => ((row(a, 4).observed as MuseaRepaired).restored = false),
    (a) => (row(a, 3).edit!.start += 1),
  ];
  assert.throws(() => projectBundles(museaProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(museaProduct, context, binary, both), String(mutate));
  }
});
