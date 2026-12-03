/** Authenticate the exact safe-base source successor before any build or timing. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { object, parseCampaignPlan, sha } from "./cache-campaign-schema.ts";

const [baseArg, headArg, outArg] = process.argv.slice(2);
assert.ok(baseArg && headArg && outArg, "base-source head-source output-receipt");
const baseRoot = resolve(baseArg),
  headRoot = resolve(headArg);
const directory = fileURLToPath(new URL(".", import.meta.url));
const receiptBytes = readFileSync(join(directory, "source-composition.json"));
const receipt: unknown = JSON.parse(receiptBytes.toString("utf8"));
object(receipt, "source receipt");
assert.equal(receipt.schema, 1);
const optimizationBytes = readFileSync(join(directory, "source-optimization.json"));
const optimization: unknown = JSON.parse(optimizationBytes.toString("utf8"));
object(optimization, "separate causal optimization receipt");
assert.equal(optimization.schema, 1);
assert.deepEqual(optimization.base, receipt.head);
const branchContextBytes = readFileSync(join(directory, "source-branch-context.json"));
const branchContext: unknown = JSON.parse(branchContextBytes.toString("utf8"));
object(branchContext, "separate branch-local context receipt");
assert.equal(branchContext.schema, 1);
assert.deepEqual(branchContext.base, optimization.head);
object(branchContext.fixture, "frozen pre-move fixture checkpoint");
const plan = parseCampaignPlan(
  JSON.parse(readFileSync(join(directory, "cache-campaign.json"), "utf8")) as unknown,
);
const observerBytes = readFileSync(join(directory, "observer-composition.json"));
const observer: unknown = JSON.parse(observerBytes.toString("utf8"));
object(observer, "reviewed observer custody");
assert.equal(observer.supplier, "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75");

function field(value: unknown, name: string): string {
  object(value, `missing ${name}`);
  const result = value[name];
  assert.equal(typeof result, "string");
  assert(typeof result === "string");
  return result;
}
function git(root: string, args: string[], env?: NodeJS.ProcessEnv): Buffer {
  const result = spawnSync("git", ["-C", root, ...args], {
    env: { ...process.env, ...env },
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, result.stderr.toString("utf8"));
  return result.stdout;
}
assert(Array.isArray(observer.files));
assert.equal(observer.files.length, 6);
for (const image of observer.files)
  assert.equal(
    sha(readFileSync(join(directory, "..", field(image, "path")))),
    field(image, "sha256"),
    "reviewed observer source changed",
  );
function source(root: string, expected: unknown, planSource: string): void {
  assert.equal(field(expected, "source"), planSource);
  assert.equal(git(root, ["rev-parse", "HEAD"]).toString("utf8").trim(), planSource);
  assert.equal(
    git(root, ["rev-parse", "HEAD^{tree}"]).toString("utf8").trim(),
    field(expected, "tree"),
  );
  assert.equal(
    git(root, ["status", "--porcelain", "--untracked-files=no"]).length,
    0,
    "source checkout must be clean",
  );
}
source(baseRoot, receipt.base, plan.baseSource);
source(headRoot, branchContext.head, plan.headSource);
assert.equal(
  git(headRoot, ["rev-parse", "HEAD^"]).toString("utf8").trim(),
  field(branchContext.fixture, "source"),
);
assert.equal(
  git(headRoot, ["rev-parse", "HEAD^^"]).toString("utf8").trim(),
  field(optimization.head, "source"),
);
git(headRoot, ["merge-base", "--is-ancestor", plan.baseSource, "HEAD"]);
object(receipt.historicalSupplier, "historical supplier");
const patch = readFileSync(join(directory, "source-delta.patch"));
assert.equal(sha(patch), field(receipt.historicalSupplier, "deltaSha256"));
assert.deepEqual(
  git(headRoot, [
    "-c",
    "core.abbrev=11",
    "diff",
    "--no-ext-diff",
    "--binary",
    plan.baseSource,
    field(receipt.head, "source"),
  ]),
  patch,
  "successor delta differs from the frozen original product delta",
);
object(optimization.delta, "optimization delta");
const optimizationPatch = readFileSync(join(directory, "source-optimization.patch"));
assert.equal(sha(optimizationPatch), field(optimization.delta, "sha256"));
assert.deepEqual(
  git(headRoot, [
    "diff",
    "--no-ext-diff",
    "--binary",
    "--full-index",
    field(receipt.head, "source"),
    field(optimization.head, "source"),
  ]),
  optimizationPatch,
  "causal child differs from its separate full-index source proof",
);
object(branchContext.delta, "branch-local context delta");
const branchContextPatch = readFileSync(join(directory, "source-branch-context.patch"));
assert.equal(sha(branchContextPatch), field(branchContext.delta, "sha256"));
assert.deepEqual(
  git(headRoot, [
    "diff",
    "--no-ext-diff",
    "--binary",
    "--full-index",
    field(optimization.head, "source"),
    plan.headSource,
  ]),
  branchContextPatch,
  "branch-local context child differs from its separate full-index source proof",
);
const scratch = mkdtempSync(join(tmpdir(), "vize-source-inverse-"));
let inverse: string, intermediate: string, branchContextInverse: string;
try {
  const patchPath = join(scratch, "source.patch");
  writeFileSync(patchPath, patch);
  const optimizationPath = join(scratch, "optimization.patch");
  writeFileSync(optimizationPath, optimizationPatch);
  const branchContextPath = join(scratch, "branch-context.patch");
  writeFileSync(branchContextPath, branchContextPatch);
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  git(headRoot, ["read-tree", "HEAD"], env);
  git(headRoot, ["apply", "--cached", "--reverse", branchContextPath], env);
  branchContextInverse = git(headRoot, ["write-tree"], env).toString("utf8").trim();
  assert.equal(
    branchContextInverse,
    field(optimization.head, "tree"),
    "branch-context inverse must recover the entire frozen f4 source",
  );
  git(headRoot, ["apply", "--cached", "--reverse", optimizationPath], env);
  intermediate = git(headRoot, ["write-tree"], env).toString("utf8").trim();
  assert.equal(
    intermediate,
    field(receipt.head, "tree"),
    "optimization inverse must recover full frozen340 source",
  );
  git(headRoot, ["apply", "--cached", "--reverse", patchPath], env);
  inverse = git(headRoot, ["write-tree"], env).toString("utf8").trim();
  assert.equal(
    inverse,
    field(receipt.base, "tree"),
    "inverse must recover the complete safe base tree",
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
assert(Array.isArray(receipt.files));
assert.equal(receipt.files.length, 26);
for (const image of receipt.files) {
  const path = field(image, "path");
  assert.equal(
    git(headRoot, ["rev-parse", `${field(receipt.head, "source")}:${path}`])
      .toString("utf8")
      .trim(),
    field(image, "headBlob"),
  );
  assert.equal(
    sha(git(headRoot, ["show", `${field(receipt.head, "source")}:${path}`])),
    field(image, "sha256"),
  );
}
assert(Array.isArray(optimization.delta.files));
assert.equal(optimization.delta.files.length, 3);
for (const image of optimization.delta.files)
  assert.equal(
    sha(git(headRoot, ["show", `${field(optimization.head, "source")}:${field(image, "path")}`])),
    field(image, "sha256"),
  );
assert(Array.isArray(branchContext.delta.files));
assert.equal(branchContext.delta.files.length, 3);
for (const image of branchContext.delta.files)
  assert.equal(
    sha(git(headRoot, ["show", `HEAD:${field(image, "path")}`])),
    field(image, "sha256"),
  );
assert(Array.isArray(receipt.locks));
assert.deepEqual(
  receipt.locks.map((lock: unknown) => field(lock, "path")),
  [
    "Cargo.lock",
    "crates/vize_incremental/providers/graph/Cargo.lock",
    "tests/formal/creusot/Cargo.lock",
    "editors/zed/Cargo.lock",
  ],
);
for (const lock of receipt.locks) {
  const path = field(lock, "path");
  const base = git(baseRoot, ["show", `HEAD:${path}`]);
  const head = git(headRoot, ["show", `HEAD:${path}`]);
  assert.deepEqual(head, base, `${path} must preserve the safe base`);
  assert.equal(sha(base), field(lock, "sha256"));
  assert.match(base.toString("utf8"), /name = "pin-project-lite"\nversion = "0\.2\.19"/u);
}
writeFileSync(
  resolve(outArg),
  JSON.stringify(
    {
      schema: 1,
      sourceReceiptSha256: sha(receiptBytes),
      optimizationReceiptSha256: sha(optimizationBytes),
      optimizationDeltaSha256: sha(optimizationPatch),
      branchContextReceiptSha256: sha(branchContextBytes),
      branchContextDeltaSha256: sha(branchContextPatch),
      observerReceiptSha256: sha(observerBytes),
      deltaSha256: sha(patch),
      base: receipt.base,
      historicalHead: receipt.head,
      priorOptimizationHead: optimization.head,
      head: branchContext.head,
      branchContextInverseTree: branchContextInverse,
      optimizationInverseTree: intermediate,
      inverseTree: inverse,
      changedFiles: receipt.files.length,
      historicalChangedFiles: receipt.files.length,
      optimizationChangedFiles: optimization.delta.files.length,
      branchContextChangedFiles: branchContext.delta.files.length,
      combinedChangedFiles: git(headRoot, ["diff", "--name-only", plan.baseSource, plan.headSource])
        .toString("utf8")
        .trim()
        .split("\n").length,
      locks: receipt.locks,
      verified: true,
    },
    null,
    2,
  ) + "\n",
);
