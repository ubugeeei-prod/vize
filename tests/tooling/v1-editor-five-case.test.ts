import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expectedLspRows,
  lspBundles,
  lspSelectors,
  productExamples,
} from "../../tools/support/compat/v1/lsp-five-case-receipts.ts";
import { LABEL_HOVER } from "../../tools/support/compat/v1/lsp-five-case-session.ts";
import type { LspCapture } from "../../tools/support/compat/v1/lsp-five-case-worker.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
import type { EditorWindow } from "../../tools/support/compat/v1/editor-five-case/window.ts";
import {
  SHIPPED_EDITORS,
  VSCODE_JSX,
} from "../../tools/support/compat/v1/editor-five-case/product.ts";
import { windowRows } from "../../tools/support/compat/v1/editor-five-case/worker.ts";

const context = {
  candidate: "a".repeat(40),
  run: 81,
  runAttempt: 1,
  job: "vscode-five-case",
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
    version: `vize-lsp 1.2.3-dev in VS Code 1.107.1`,
    vue: { ...context.vue },
    rows: expectedLspRows(VSCODE_JSX),
  };
}

const planned = productExamples(VSCODE_JSX).filter(
  (example) => example.vue === "3.x" && example.case === "negative",
);

/** A window that shows exactly what the authored files deserve. */
function window(): EditorWindow {
  return {
    status: 0,
    signal: null,
    output: "",
    log: "",
    serverExits: [0],
    report: {
      editor: VSCODE_JSX.hosts.vscode!.version,
      failure: null,
      files: planned.map((example) =>
        example.steps.map((step, index) => ({
          uri: `file:///app/src/${example.filename}`,
          version: index + 1,
          text: step.text,
          language: example.languageId,
          hover: LABEL_HOVER,
          diagnostics: structuredClone(step.diagnostics),
        })),
      ),
    },
  };
}

void test("VS Code covers every case of standalone JSX and TSX on each Vue line", () => {
  const receipts = lspBundles(context, [attempt(), attempt()], VSCODE_JSX).flatMap(
    (bundle) => bundle.receipts,
  );
  const selectors = lspSelectors(buildV1SupportMatrix(), VSCODE_JSX);
  assert.equal(selectors.length, 20);
  assert.deepEqual(
    receipts.map((receipt) => receipt.selectorId).toSorted(),
    selectors.map((row) => row.id).toSorted(),
  );
  assert.deepEqual([...new Set(receipts.map((receipt) => receipt.combinationId))].toSorted(), [
    "vscode-jsx-vue27/jsx-jsx-typecheck",
    "vscode-jsx-vue27/tsx-jsx-typecheck",
    "vscode-jsx-vue3x/jsx-jsx-typecheck",
    "vscode-jsx-vue3x/tsx-jsx-typecheck",
  ]);
});

void test("a window's rows are what it showed", () => {
  const expected = expectedLspRows(VSCODE_JSX).filter(
    (row) => row.vue === "3.x" && row.case === "negative",
  );
  assert.deepEqual(windowRows("vscode", VSCODE_JSX.hosts.vscode!, planned, window()), expected);

  const silent = window();
  silent.report!.files[0]![0]!.hover = null;
  assert.equal(
    windowRows("vscode", VSCODE_JSX.hosts.vscode!, planned, silent)[0]!.checked[0],
    false,
  );
  const stuck = window();
  stuck.serverExits = [];
  assert.notDeepEqual(windowRows("vscode", VSCODE_JSX.hosts.vscode!, planned, stuck), expected);

  const refused: Array<(seen: EditorWindow) => void> = [
    (seen) => (seen.report = null),
    (seen) => (seen.report!.failure = "timed out"),
    (seen) => (seen.report!.editor = "1.0.0"),
    (seen) => void seen.report!.files.pop(),
    (seen) => void seen.report!.files[0]!.pop(),
    (seen) => (seen.report!.files[0]![0]!.text += " "),
  ];
  for (const mutate of refused) {
    const seen = window();
    mutate(seen);
    assert.throws(
      () => windowRows("vscode", VSCODE_JSX.hosts.vscode!, planned, seen),
      mutate.toString(),
    );
  }
});

void test("identically wrong VS Code replays are refused", () => {
  const mutations: Array<(capture: LspCapture) => void> = [
    (capture) => (capture.version = "vize-lsp 1.2.3-dev"),
    (capture) => void capture.rows.pop(),
    (capture) => void capture.rows[0]!.published.pop(),
    (capture) => (capture.rows[0]!.checked[0] = false),
    (capture) => (capture.rows[0]!.exit = { editor: 1, signal: null, servers: [0] }),
    (capture) => (capture.rows[0]!.exit = { editor: 0, signal: null, servers: [0, 0] }),
  ];
  for (const mutate of mutations) {
    const edited = attempt();
    mutate(edited);
    assert.throws(
      () => lspBundles(context, [edited, structuredClone(edited)], VSCODE_JSX),
      mutate.toString(),
    );
  }
});

void test("the shipped editors each show every Vue and art case", () => {
  const shipped = {
    ...attempt(),
    version: "vize-lsp 1.2.3-dev in VS Code 1.107.1, Neovim 0.11.4, Helix 25.07.1",
    rows: expectedLspRows(SHIPPED_EDITORS),
    notDriven: ["Zed", "Vim", "Emacs"],
  };
  const receipts = lspBundles(
    context,
    [shipped, structuredClone(shipped)],
    SHIPPED_EDITORS,
  ).flatMap((bundle) => bundle.receipts);
  assert.equal(receipts.length, 20);
  assert.deepEqual(
    [...new Set(shipped.rows.map((row) => `${row.host}: ${row.observes}`))],
    [
      "vscode: applied by the editor",
      "neovim: applied by the editor",
      "helix: received by the editor",
    ],
  );
  // The capture must name the advertised editors it says nothing about.
  const silent = { ...structuredClone(shipped), notDriven: undefined };
  assert.throws(() => lspBundles(context, [silent, structuredClone(silent)], SHIPPED_EDITORS));
  // One editor that shows something else refuses the product.
  for (const host of Object.keys(SHIPPED_EDITORS.hosts)) {
    const edited = structuredClone(shipped);
    edited.rows.find((row) => row.host === host)!.checked[0] = false;
    assert.throws(
      () => lspBundles(context, [edited, structuredClone(edited)], SHIPPED_EDITORS),
      host,
    );
  }
});
