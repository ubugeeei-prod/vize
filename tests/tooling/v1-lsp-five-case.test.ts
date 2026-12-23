import assert from "node:assert/strict";
import { test } from "node:test";
import { builtServer } from "../../tools/commands/release/v1-lsp-five-case.ts";
import {
  applyEdit,
  editBetween,
  LSP_LAYOUTS,
  LSP_VUE_LINES,
  lspExamples,
  offsetAt,
} from "../../tools/support/compat/v1/lsp-five-case.ts";
import type { Range } from "../../tools/support/compat/v1/lsp-five-case-findings.ts";
import {
  expectedLspRows,
  lspBundles,
  lspSelectors,
} from "../../tools/support/compat/v1/lsp-five-case-receipts.ts";
import type { LspCapture } from "../../tools/support/compat/v1/lsp-five-case-worker.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";

const context = {
  candidate: "a".repeat(40),
  run: 81,
  runAttempt: 1,
  job: "lsp-five-case",
  node: "v24.14.0",
  binary: "/checkout/target/ci/vize-lsp",
  binarySha256: "b".repeat(64),
  dependencySha256: "c".repeat(64),
  version: "1.2.3",
  vue: { "2.7": "2.7.16", "3.x": "3.5.48" },
};

function attempt(): LspCapture {
  return {
    node: context.node,
    os: "linux",
    architecture: "x64",
    glibc: "2.39",
    binary: context.binary,
    sha256: context.binarySha256,
    version: "vize-lsp 1.2.3-dev",
    vue: { ...context.vue },
    rows: expectedLspRows(),
  };
}

const slice = (text: string, range: Range) =>
  text.slice(offsetAt(text, range.start), offsetAt(text, range.end));

void test("the language server covers every case of each observed combination", () => {
  const matrix = buildV1SupportMatrix();
  const receipts = lspBundles(context, [attempt(), attempt()]).flatMap((b) => b.receipts);
  assert.deepEqual(
    receipts.map((r) => r.selectorId).toSorted(),
    lspSelectors(matrix)
      .map((row) => row.id)
      .toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((r) => r.combinationId))].toSorted(), [
    "lsp-server-vue27/art-vue",
    "lsp-server-vue27/js",
    "lsp-server-vue27/jsx",
    "lsp-server-vue27/ts",
    "lsp-server-vue27/tsx",
    "lsp-server-vue27/vue",
    "lsp-server-vue3x/art-vue",
    "lsp-server-vue3x/js",
    "lsp-server-vue3x/jsx",
    "lsp-server-vue3x/ts",
    "lsp-server-vue3x/tsx",
    "lsp-server-vue3x/vue",
  ]);
  for (const receipt of receipts) {
    assert.deepEqual(receipt.sourcePacket, receipt.candidatePacket);
    assert.equal(receipt.runtime.vue, receipt.selectorId.includes("-vue27/") ? "2.7" : "3.x");
  }
});

void test("every language server selector has its own observations", () => {
  const receipts = lspBundles(context, [attempt(), attempt()]).flatMap((b) => b.receipts);
  const observed = receipts.map(({ sourcePacket }) => JSON.stringify(sourcePacket));
  assert.equal(new Set(observed).size, receipts.length);
});

void test("authored ranges and incremental edits use UTF-16 units on whole code points", () => {
  assert.deepEqual(editBetween("a🌸b", "a🌺b"), {
    range: { start: { line: 0, character: 1 }, end: { line: 0, character: 3 } },
    text: "🌺",
  });
  const examples = lspExamples();
  assert.equal(examples.length, 12 * 5 * LSP_LAYOUTS.length);
  for (const { steps, case: kase, filename } of examples) {
    let text = steps[0]!.text;
    for (const step of steps) {
      if (step.edit) text = applyEdit(text, step.edit);
      assert.equal(text, step.text);
    }
    assert.equal(text.split("\r\n").length > 1, filename.split("/")[0] === "crlf");
    assert.deepEqual(steps.at(-1)!.diagnostics, [], "every document ends repaired");
    assert.ok(
      steps.some((step) =>
        step.diagnostics.some((d) => d.code === 1109 || d.source === "vize/jsx"),
      ),
      "every session passes through a malformed unsaved edit",
    );
    if (kase === "boundary") {
      const [finding] = steps[0]!.diagnostics;
      assert.equal(slice(steps[0]!.text, finding!.range), "𠮷野");
      assert.equal(finding!.range.end.character - finding!.range.start.character, 3);
    }
  }
});

void test("the Vue line decides what the same authored API means", () => {
  const codes = (line: string, kind: string) =>
    expectedLspRows()
      .find((row) => row.vue === line && row.sourceKind === kind && row.case === "negative")!
      .published[0]!.map((d) => d.code);
  assert.deepEqual(codes("2.7", "vue"), [2339, 2339]);
  assert.deepEqual(codes("3.x", "vue"), ["vue/no-deprecated-v-on-native-modifier", 2339, 2339]);
  assert.deepEqual(codes("2.7", "art-vue"), [2339, 2339]);
  assert.deepEqual(codes("3.x", "art-vue"), ["vue/no-deprecated-v-on-native-modifier", 2339, 2339]);
  assert.deepEqual(codes("2.7", "tsx"), [2339, 2345]);
  assert.deepEqual(codes("3.x", "jsx"), [2339, 2345, 6385]);
  assert.deepEqual(codes("2.7", "ts"), [2339]);
  assert.deepEqual(codes("3.x", "ts"), [2339, 6385]);
  const declared = new Set<string>(
    buildV1SupportMatrix()
      .caseSelectors.filter((row) => row.product === "lsp-server")
      .map((row) => row.vue),
  );
  for (const line of Object.keys(LSP_VUE_LINES)) assert.ok(declared.has(line), line);
});

void test("stale or identically corrupted server captures are refused", () => {
  assert.throws(() => lspBundles(context, [attempt()]));
  const mutations: Array<(a: LspCapture) => void> = [
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => (a.binary += ".other"),
    (a) => (a.version = "vize-lsp 1.2.2-dev"),
    (a) => (a.version = "vize-lsp 1.2.3"),
    (a) => (a.node = "v22.0.0"),
    (a) => (a.os = "darwin"),
    (a) => (a.glibc = null),
    (a) => (a.vue["2.7"] = "3.5.48"),
    (a) => a.rows.pop(),
    (a) => a.rows.reverse(),
    (a) => (a.rows[0]!.exit = { answer: null, code: 1, signal: null, trailingBytes: 0 }),
    (a) => (a.rows[0]!.exit = { answer: null, code: 0, signal: "SIGKILL", trailingBytes: 0 }),
    (a) => a.rows.find((row) => row.case === "negative")!.published[0]!.reverse(),
    (a) => a.rows.find((row) => row.case === "negative")!.published[0]![0]!.range.end.character++,
    (a) => a.rows.find((row) => row.case === "repair")!.published.pop(),
    (a) => (a.rows[0]!.checked[0] = false),
  ];
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    assert.throws(() => lspBundles(context, [edited, structuredClone(edited)]), mutate.toString());
  }
  assert.throws(() => lspBundles({ ...context, run: 0 }, [attempt(), attempt()]));
});

void test("the observed server is the one executable Cargo reports for this checkout", () => {
  const artifact = (name: string, kind: string, executable: string | null) =>
    JSON.stringify({ reason: "compiler-artifact", target: { name, kind: [kind] }, executable });
  const server = artifact("vize-lsp", "bin", "/target/ci/vize-lsp");
  const library = artifact("vize", "lib", null);
  assert.equal(builtServer([library, server, ""].join("\n")), "/target/ci/vize-lsp");
  assert.throws(() => builtServer(library));
  assert.throws(() => builtServer([server, server].join("\n")));
});
