/** Exercise source custody under the two real Git abbreviation environments. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { object } from "./cache-campaign-schema.ts";

const directory = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(directory, "../..");
const base = process.env.VIZE_SOURCE_CONTROL_BASE ?? join(workspace, "base");
const head = process.env.VIZE_SOURCE_CONTROL_HEAD ?? join(workspace, "head");
const evidence = process.env.VIZE_SOURCE_CONTROL_EVIDENCE
  ? resolve(process.env.VIZE_SOURCE_CONTROL_EVIDENCE)
  : mkdtempSync(join(tmpdir(), "vize-source-rendering-controls-"));
mkdirSync(evidence, { recursive: true });
const frozen: unknown = JSON.parse(
  readFileSync(join(directory, "source-composition.json"), "utf8"),
);
object(frozen, "frozen source custody");
object(frozen.base, "base custody");
object(frozen.head, "head custody");
object(frozen.historicalSupplier, "historical delta custody");
const frozenBase = frozen.base;
const optimization: unknown = JSON.parse(
  readFileSync(join(directory, "source-optimization.json"), "utf8"),
);
object(optimization, "separate causal source custody");
object(optimization.head, "causal head");
const priorOptimizationHead = optimization.head;
const branchContext: unknown = JSON.parse(
  readFileSync(join(directory, "source-branch-context.json"), "utf8"),
);
object(branchContext, "separate branch-local context custody");
object(branchContext.head, "branch-local context head");
const frozenHead = branchContext.head;
const historicalHead = frozen.head;
const historicalSupplier = frozen.historicalSupplier;

function verify(width: number, headRoot: string, output: string) {
  assert(!existsSync(output), "source control must not overwrite a prior receipt");
  return spawnSync(
    process.execPath,
    [join(directory, "verify-source-composition.ts"), base, headRoot, output],
    {
      encoding: "utf8",
      maxBuffer: 1024 * 1024,
      env: {
        ...process.env,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "core.abbrev",
        GIT_CONFIG_VALUE_0: String(width),
      },
    },
  );
}

test("source custody retains exact patch bytes under ambient Git abbreviation widths eight and eleven", () => {
  for (const width of [8, 11]) {
    const output = join(evidence, `abbrev-${width}.json`);
    const result = verify(width, head, output);
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, result.stderr);
    const actual: unknown = JSON.parse(readFileSync(output, "utf8"));
    object(actual, "verified source custody");
    assert.deepEqual(actual.base, frozenBase);
    assert.deepEqual(actual.head, frozenHead);
    assert.equal(actual.inverseTree, frozenBase.tree);
    assert.equal(actual.deltaSha256, historicalSupplier.deltaSha256);
    assert.equal(actual.changedFiles, 26);
    assert.equal(actual.historicalChangedFiles, 26);
    assert.equal(actual.optimizationChangedFiles, 3);
    assert.equal(actual.branchContextChangedFiles, 3);
    assert.equal(actual.combinedChangedFiles, 28);
    assert.deepEqual(actual.priorOptimizationHead, priorOptimizationHead);
    assert.equal(actual.branchContextInverseTree, priorOptimizationHead.tree);
    assert.deepEqual(actual.historicalHead, historicalHead);
    assert.equal(actual.optimizationInverseTree, historicalHead.tree);
    assert.deepEqual(actual.locks, frozen.locks);
    assert.equal(actual.verified, true);
  }
});

test("a wrong source head is refused before any custody receipt is written", () => {
  const output = join(evidence, "wrong-head-must-not-exist.json");
  const result = verify(8, base, output);
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Expected values to be strictly equal/u);
  assert(!existsSync(output), "wrong source cannot create a positive custody receipt");
  writeFileSync(
    join(evidence, "wrong-head-refusal.json"),
    JSON.stringify(
      {
        exitCode: result.status,
        positiveReceiptWritten: false,
        stderr: result.stderr,
      },
      null,
      2,
    ) + "\n",
  );
});
