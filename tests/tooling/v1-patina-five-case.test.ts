import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expectedPatinaRows,
  observePatina,
  patinaExamples,
} from "../../tools/support/compat/v1/patina-five-case.ts";
import { patinaBundles } from "../../tools/support/compat/v1/patina-five-case-receipts.ts";
import type { PatinaCapture } from "../../tools/support/compat/v1/patina-five-case-worker.ts";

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
function attempt(): PatinaCapture {
  return {
    node: context.runtimeNode,
    os: "linux",
    architecture: "x64",
    glibc: "2.39",
    binary,
    sha256: context.binarySha256,
    token: context.buildToken,
    rows: expectedPatinaRows(),
  };
}

void test("Patina proves five Vue 3 cases in each syntax with real path variants", () => {
  const rows = patinaBundles(context, binary, [attempt(), attempt()]).flatMap((b) => b.receipts);
  assert.equal(new Set(rows.map((r) => r.selectorId)).size, 25);
  assert.equal(new Set(rows.map((r) => r.combinationId)).size, 5);
  for (const r of rows) assert.deepEqual(r.sourcePacket, r.candidatePacket);
  const examples = patinaExamples();
  assert.equal(examples.length, 75);
  const observed = observePatina((text, options) => {
    const match = examples.find((e) => e.options.filename === options.filename && e.text === text);
    if (match) return match.expected;
    assert.ok(examples.find((e) => e.options.filename === options.filename && e.fixed === text));
    return { filename: options.filename, diagnostics: [], errorCount: 0, warningCount: 0 };
  });
  assert.deepEqual(observed, expectedPatinaRows());
  assert.throws(() => observePatina(() => ({})));
});

void test("Patina rejects stale or identically corrupted captures in both processes", () => {
  assert.throws(() => patinaBundles(context, binary, [attempt()]));
  const mutations: Array<(a: PatinaCapture) => void> = [
    (a) => {
      a.token = null;
    },
    (a) => {
      a.binary += ".other";
    },
    (a) => {
      a.sha256 = "0".repeat(64);
    },
    (a) => {
      a.node = "v22.0.0";
    },
    (a) => {
      a.rows.reverse();
    },
    (a) => {
      a.rows.pop();
    },
    (a) => {
      a.rows.find((r) => r.edit)!.edit!.start++;
    },
    (a) => {
      a.rows.find((r) => r.repaired)!.repaired!.clean.errorCount++;
    },
    (a) => {
      a.rows.find((r) => r.report.diagnostics.length)!.report.diagnostics[0]!.location.start
        .offset++;
    },
    (a) => {
      a.rows.find((r) => r.repaired)!.report.diagnostics[0]!.fix!.edits[0]!.newText = "";
    },
  ];
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    assert.throws(() => patinaBundles(context, binary, [edited, structuredClone(edited)]));
  }
});
