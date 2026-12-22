import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBundles } from "../../tools/support/compat/v1/check-five-case-receipts.ts";
import type { CheckCapture } from "../../tools/support/compat/v1/check-five-case-worker.ts";
import {
  CHECK_VUE_MODES,
  applyCheckEdit,
  checkProjects,
  checkSelectors,
} from "../../tools/support/compat/v1/check-five-case.ts";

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

function attempt(): CheckCapture {
  return {
    node: context.runtimeNode,
    os: "linux",
    architecture: "x64",
    glibc: "2.39",
    binary,
    sha256: context.binarySha256,
    token: context.buildToken,
    projects: checkProjects(),
    teardowns: [],
  };
}

void test("vize check seals every selector it runs, in the selector's own Vue mode", () => {
  const receipts = checkBundles(context, binary, [attempt(), attempt()]).flatMap((b) => b.receipts);
  assert.deepEqual(
    receipts.map((r) => r.selectorId).toSorted(),
    checkSelectors()
      .map((s) => s.id)
      .toSorted(),
  );
  assert.equal(new Set(receipts.map((r) => r.combinationId)).size, 8);
  for (const receipt of receipts) assert.deepEqual(receipt.sourcePacket, receipt.candidatePacket);
  for (const project of checkProjects()) {
    assert.equal(
      project.tsconfig.vueCompilerOptions.target,
      CHECK_VUE_MODES[project.vue]!.target,
      project.combination,
    );
    assert.equal(project.control.status, 1, "the other mode's sources must fail");
  }
});

void test("a malformed edit and its repair start from the previous bytes", () => {
  for (const { cases } of checkProjects()) {
    const [clean, , , broken, repaired] = cases;
    for (const [index, file] of clean!.files.entries()) {
      const edited = applyCheckEdit(Buffer.from(file.text), broken!.edits![index]!);
      assert.equal(edited.toString("utf8"), broken!.files[index]!.text);
      assert.equal(
        applyCheckEdit(edited, repaired!.edits![index]!).toString("utf8"),
        repaired!.files[index]!.text,
      );
      assert.equal(repaired!.files[index]!.text, file.text);
    }
    assert.deepEqual(
      cases.map((row) => row.status),
      [0, 1, 1, 1, 0],
    );
  }
});

void test("vize check rejects stale or identically corrupted captures in both processes", () => {
  assert.throws(() => checkBundles(context, binary, [attempt()]));
  const mutations: Array<(a: CheckCapture) => void> = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => (a.node = "v22.0.0"),
    (a) => a.projects.pop(),
    (a) => a.projects.reverse(),
    (a) => (a.projects[0]!.tsconfig.vueCompilerOptions.target = 3),
    (a) => (a.projects[0]!.cases[1]!.status = 0),
    (a) => (a.projects[0]!.cases[1]!.progress = ""),
    (a) => a.projects[0]!.cases[1]!.report.files[0]!.diagnostics.reverse(),
    (a) => a.projects[0]!.cases[1]!.report.files.reverse(),
    (a) => a.projects[0]!.cases[3]!.edits![0]!.start++,
    (a) => (a.projects[0]!.control.report.files[0]!.diagnostics = []),
  ];
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    assert.throws(() => checkBundles(context, binary, [edited, structuredClone(edited)]));
  }
});
