import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpObservation } from "../../tools/support/compat/v1/musea-mcp-five-case/expected.ts";
import { museaMcpProduct } from "../../tools/support/compat/v1/musea-mcp-five-case/receipts.ts";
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

const attempt = (): ProjectCapture<McpObservation> => ({
  node: context.runtimeNode,
  os: "linux",
  architecture: "x64",
  glibc: "2.39",
  binary,
  sha256: context.binarySha256,
  token: context.buildToken,
  projects: museaMcpProduct.projects(),
});

void test("The Musea MCP server seals five cases for every Vue it shows", () => {
  const bundles = projectBundles(museaMcpProduct, context, binary, [attempt(), attempt()]);
  const receipts = bundles.flatMap((bundle) => bundle.receipts);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    museaMcpProduct
      .selectors()
      .map((selector) => selector.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "musea-vue3.x/art-vue",
  ]);
  for (const receipt of receipts) assert.equal(receipt.museaIntegration, "mcp");
  for (const project of museaMcpProduct.projects()) {
    for (const { rows } of project.cases)
      assert.deepEqual(
        rows.map((row) => row.topology),
        V1_TOPOLOGIES,
      );
  }
});

void test("the Musea MCP repair is the inverse of the malformed edit", () => {
  for (const { cases } of museaMcpProduct.projects())
    for (const [index, positive] of cases[0]!.rows.entries()) {
      const malformed = cases[3]!.rows[index]!;
      const repair = cases[4]!.rows[index]!;
      assert.equal(applyViteEdit(positive.source, malformed.edit!), malformed.source);
      assert.equal(applyViteEdit(malformed.source, repair.edit!), positive.source);
    }
});

void test("stale or identically corrupted Musea MCP captures are rejected", () => {
  const seen = (capture: ProjectCapture<McpObservation>, kind: number) =>
    capture.projects[0]!.cases[kind]!.rows[0]!;
  const mutations: ((capture: ProjectCapture<McpObservation>) => void)[] = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => a.projects.pop(),
    (a) => a.projects[0]!.cases[0]!.rows.reverse(),
    (a) => (seen(a, 0).observed.answers.analysis = { result: { props: [], emits: [] } }),
    (a) => (seen(a, 0).observed.answers.stories = seen(a, 2).observed.answers.stories),
    (a) =>
      (seen(a, 0).observed.answers.generated = {
        error: { code: -32603, message: "Missing field `propType`" },
      }),
    (a) => (seen(a, 0).observed.status = null),
    (a) => (seen(a, 1).observed.answers.list = seen(a, 0).observed.answers.list),
    (a) => seen(a, 1).observed.log.pop(),
    (a) => (seen(a, 3).observed.log = []),
    (a) => seen(a, 4).observed.log.push("Failed to parse"),
    (a) => (seen(a, 4).observed.answers = seen(a, 3).observed.answers),
    (a) => (seen(a, 3).edit!.start += 1),
  ];
  assert.throws(() => projectBundles(museaMcpProduct, context, binary, [attempt()]));
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(museaMcpProduct, context, binary, both), String(mutate));
  }
});
