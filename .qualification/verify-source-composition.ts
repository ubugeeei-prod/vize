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
source(headRoot, receipt.head, plan.headSource);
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
    plan.headSource,
  ]),
  patch,
  "successor delta differs from the frozen original product delta",
);
const scratch = mkdtempSync(join(tmpdir(), "vize-source-inverse-"));
let inverse: string;
try {
  const patchPath = join(scratch, "source.patch");
  writeFileSync(patchPath, patch);
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  git(headRoot, ["read-tree", "HEAD"], env);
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
    git(headRoot, ["rev-parse", `HEAD:${path}`])
      .toString("utf8")
      .trim(),
    field(image, "headBlob"),
  );
  assert.equal(sha(git(headRoot, ["show", `HEAD:${path}`])), field(image, "sha256"));
}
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
      observerReceiptSha256: sha(observerBytes),
      deltaSha256: sha(patch),
      base: receipt.base,
      head: receipt.head,
      inverseTree: inverse,
      changedFiles: receipt.files.length,
      locks: receipt.locks,
      verified: true,
    },
    null,
    2,
  ) + "\n",
);
