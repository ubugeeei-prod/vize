import {
  PATINA_RULES,
  capturePatinaRegistry,
} from "../../tools/support/compat/v1/patina-rule-registry.ts";
import { patinaHostReceipts } from "../../tools/support/compat/v1/native-product-host.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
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
    registry: structuredClone([...PATINA_RULES]),
    rows: expectedPatinaRows(),
  };
}

void test("Patina proves five cases for both Vue 2.7 and Vue 3 in each syntax with real path variants", () => {
  const rows = patinaBundles(context, binary, [attempt(), attempt()]).flatMap((b) => b.receipts);
  assert.equal(new Set(rows.map((r) => r.selectorId)).size, 110);
  assert.equal(new Set(rows.map((r) => r.combinationId)).size, 22);
  for (const r of rows) assert.deepEqual(r.sourcePacket, r.candidatePacket);
  const examples = patinaExamples();
  assert.equal(examples.length, 330);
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
      a.registry.pop();
    },
    (a) => {
      a.registry[1] = a.registry[0]!;
    },
    (a) => {
      a.registry.reverse();
    },
    (a) => {
      const [name, category, plain, fixable] = a.registry[0]!;
      a.registry[0] = [name, category, !plain, fixable];
    },
    (a) => {
      const [name, category, plain, fixable] = a.registry[0]!;
      a.registry[0] = [name, category, plain, !fixable];
    },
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
      a.rows.find((r) => r.options.vueVersion === "2.7")!.options.vueVersion = "3";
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

void test("Patina requires all eleven kinds for Vue 2.7 and Vue 3 on one observed host", () => {
  const matrix = buildV1SupportMatrix();
  const bundles = patinaBundles(context, binary, [attempt(), attempt()]);
  const rows = patinaHostReceipts(matrix, context, bundles);
  assert.equal(rows.length, 110);
  assert.deepEqual(
    new Set(rows.map((r) => r.row)),
    new Set([
      "native-linter/2.7/analysis/node-24/x86_64-unknown-linux-gnu",
      "native-linter/3.x/analysis/node-24/x86_64-unknown-linux-gnu",
    ]),
  );
  assert.equal(rows.filter((r) => r.classification === "automated-negative").length, 22);
  assert.ok(rows.every((r) => r.qualificationSet === null));
  assert.throws(() => patinaHostReceipts(matrix, context, bundles.slice(1)));
  assert.throws(() => patinaHostReceipts(matrix, { ...context, runAttempt: 2 }, bundles));
});

void test("matching lint reports cannot admit a missing native rule registry", () => {
  const stale = attempt();
  Reflect.deleteProperty(stale, "registry");
  assert.throws(() => patinaBundles(context, binary, [stale, structuredClone(stale)]));
});

void test("the full Patina inventory partitions declared script and fix support independently", () => {
  const native = PATINA_RULES.map(([name, category, plainScripts, fixable]) => ({
    name,
    category,
    plainScripts,
    fixable,
  }));
  assert.deepEqual(capturePatinaRegistry(native), PATINA_RULES);
  assert.throws(() => capturePatinaRegistry(native.slice(1)));
  assert.throws(() => capturePatinaRegistry([native[1], ...native.slice(1)]));
  assert.throws(() =>
    capturePatinaRegistry([{ ...native[0], plainScripts: 0 }, ...native.slice(1)]),
  );
  const matrix = buildV1SupportMatrix();
  assert.equal(matrix.patinaRules.ruleCount, 384);
  assert.deepEqual(matrix.patinaRules.declarations, [
    { plainScripts: false, fixable: false, count: 264 },
    { plainScripts: false, fixable: true, count: 24 },
    { plainScripts: true, fixable: false, count: 90 },
    { plainScripts: true, fixable: true, count: 6 },
  ]);
  assert.ok(
    matrix.knownGaps.some((gap) => gap.id === "linter-rule-partition" && gap.state === "blocking"),
  );
});
