import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  expectedBuildIdentity,
  validateBuildReceipt,
  type BuildReceipt,
} from "../differential/build-receipt.ts";
import { loadHistoryManifest, runHistoryCase } from "../differential/lsp-history.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const ids = new Set([
  "lsp/fix-history/ambient-global-component-props-3011",
  "lsp/fix-history/ambient-global-slot-host-3011",
  "lsp/fix-history/global-declaration-file-events-3013",
  "lsp/fix-history/global-declaration-excluded-and-nuxt-events-3015",
]);

function selectedCases() {
  const cases = loadHistoryManifest(root).cases.filter(({ data }) => ids.has(data.id));
  assert.equal(cases.length, ids.size);
  return cases;
}

void test("global declaration history preserves the original inputs and complete packets", () => {
  const cases = selectedCases();
  for (const [legacy, history] of [
    ["declared-global-component-props", "ambient-global-component-props-3011"],
    ["declared-global-slot-host", "ambient-global-slot-host-3011"],
  ]) {
    const directory = path.join(root, "tests/_fixtures/differential/lsp", legacy);
    const original = JSON.parse(fs.readFileSync(path.join(directory, "case.json"), "utf8")) as {
      entry: string;
      files: { runtimePath: string; source: string }[];
      initialDiagnostics: unknown[];
    };
    const retained = cases.find(({ data }) => data.id === `lsp/fix-history/${history}`);
    assert(retained);
    assert.deepEqual(
      retained.data.files,
      Object.fromEntries(
        original.files.map(({ runtimePath, source }) => [
          runtimePath,
          fs.readFileSync(path.join(directory, source), "utf8"),
        ]),
      ),
    );
    assert.deepEqual(retained.expected, [
      { step: 1, version: 1, diagnostics: original.initialDiagnostics },
    ]);
  }
});

void test("source-built LSP reproduces global declaration lifecycle history", async (t) => {
  const binary = path.join(root, "target/ci", process.platform === "win32" ? "vize.exe" : "vize");
  const receipt = JSON.parse(
    fs.readFileSync(`${binary}.differential-build.json`, "utf8"),
  ) as BuildReceipt;
  validateBuildReceipt(receipt, expectedBuildIdentity(root));
  for (const { data, expected } of selectedCases()) {
    await t.test(data.id, async () => {
      const { records } = await runHistoryCase(data, binary, { capture: false, expected });
      assert.deepEqual(records, expected);
    });
  }
});
