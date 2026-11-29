import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { test } from "vite-plus/test";

import { formatSfcLintResults, lintSfcFiles } from "../../scripts/source-quality/lint-sfc.ts";
import type { SfcLintFunction } from "../../scripts/source-quality/lint-sfc.ts";

/**
 * Every public SFC under `src`, listed independently of the lint walker.
 * Example SFCs are documentation fixtures and stay outside the gate.
 */
function expectedSfcFiles(): string[] {
  return globSync("src/**/*.vue")
    .map((filename) => filename.split(path.sep).join("/"))
    .filter((filename) => !filename.split("/").includes("examples"))
    .sort();
}

test("discovers every SFC with the opinionated Vize contract", async () => {
  const requests: Parameters<SfcLintFunction>[1][] = [];
  const lint: SfcLintFunction = (_source, options) => {
    requests.push(options);
    return { diagnostics: [] };
  };
  const results = await lintSfcFiles(lint);
  const expected = expectedSfcFiles();

  // Guard the oracle itself so an empty or misrooted listing cannot pass.
  assert.ok(expected.length > 300, `expected the package SFC inventory, got ${expected.length}`);
  for (const anchor of [
    "src/components/button/button.vue",
    "src/families/menus/menu/menu-content.vue",
    "src/families/typography/text/text.vue",
  ]) {
    assert.ok(expected.includes(anchor), `${anchor} must be in the SFC inventory`);
  }
  assert.equal(
    expected.some((filename) => filename.includes("/examples/")),
    false,
    "example SFCs stay outside the gate",
  );

  assert.deepEqual(
    results.map((result) => result.filename.split(path.sep).join("/")),
    expected,
  );
  assert.deepEqual(
    requests,
    expected.map((filename) => ({
      filename: path.resolve(filename),
      preset: "opinionated" as const,
      typeAware: true as const,
      helpLevel: "short" as const,
    })),
  );
  assert.equal(formatSfcLintResults(results), "");
});

test("the SFC lint entrypoint applies the package compatibility rules", async () => {
  const lintScript = await readFile(path.resolve("scripts/lint-sfc.ts"), "utf8");

  assert.match(
    lintScript,
    /import \{ getNativeBuildToken, lintPatinaSfc \} from "@vizejs\/native";/,
  );
  assert.match(lintScript, /const lintCoreSfc: SfcLintFunction = \(source, options\) =>/);
  assert.match(lintScript, /customEventNameCasing: "camelCase"/);
  assert.match(lintScript, /const packageCompatibilityRules = new Set\(\[/);
  assert.match(lintScript, /"script\/define-props-destructuring"/);
  assert.match(lintScript, /"vue\/multi-word-component-names"/);
  assert.match(lintScript, /"script\/require-default-prop"/);
  assert.match(lintScript, /"script\/no-boolean-default"/);
  assert.match(lintScript, /"vue\/html-self-closing"/);
  assert.match(lintScript, /"script\/require-explicit-slots"/);
  assert.match(lintScript, /"vue\/v-on-handler-style"/);
  assert.match(lintScript, /"vue\/no-root-v-if"/);
  assert.match(lintScript, /"vue\/no-negated-v-if-condition"/);
  assert.match(lintScript, /"vue\/require-component-is"/);
  assert.match(lintScript, /packageCompatibilityRules\.has\(diagnostic\.rule\)/);
  assert.match(lintScript, /corsaPath: workspaceCorsaPath/);
  assert.match(lintScript, /lintFiles\(lintCoreSfc, sourceRoots\)/);
  assert.match(
    lintScript,
    /runSfcLintCli\(lintCoreSfc, sourceRoots\.length > 0 \? sourceRoots : "src"\)/,
  );
});

test("disabled custody can import in the actual Vitest module runner without a file URL", async () => {
  const { evidenceVariable, restoreEvidenceActivation, writeEvidenceActivation } =
    await import("../../scripts/source-quality/evidence-activation.ts");
  const env: NodeJS.ProcessEnv = { VIZE_UNRELATED_EVIDENCE: "preserved" };
  assert.equal(writeEvidenceActivation(env), false);
  assert.equal(restoreEvidenceActivation(env), false);
  assert.equal(env[evidenceVariable], undefined);
  assert.deepEqual(env, { VIZE_UNRELATED_EVIDENCE: "preserved" });
});
