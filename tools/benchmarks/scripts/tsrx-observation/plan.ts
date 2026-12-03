/** The prospective observer cannot replace or reinterpret the immutable 772 recipe. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { sha, object } from "./schema.ts";
import { strictUtf8 } from "./raw-bytes.ts";

export const BASE_PLAN_SHA256 = "31cc4c70d0a85305400a362bf8baec5dcccd761ece165c8a000ab2305a45f29a";
export const PROSPECTIVE_PLAN = "tools/benchmarks/tsrx-owned-observer-plan.json";
export function verifyObserverPlan(root: string) {
  const baseBytes = readFileSync(join(root, "tools/benchmarks/tsrx-safe-qualification-plan.json"));
  assert.equal(sha(baseBytes), BASE_PLAN_SHA256, "historical plan cannot be rewritten");
  const original = JSON.parse(strictUtf8(baseBytes));
  const bytes = readFileSync(join(root, PROSPECTIVE_PLAN));
  const plan: unknown = JSON.parse(strictUtf8(bytes));
  object(plan, "prospective observer plan required");
  assert.equal(plan.schema, 1);
  assert.equal(plan.basePlanSha256, BASE_PLAN_SHA256);
  object(plan.unchanged, "all original product and workload gates required");
  assert.deepEqual(plan.unchanged.source, original.source);
  assert.deepEqual(plan.unchanged.correctness, original.correctness);
  assert.deepEqual(plan.unchanged.library, original.library);
  assert.deepEqual(plan.unchanged.cli, original.cli);
  assert.deepEqual(plan.unchanged.nonAcceptance, original.nonAcceptance);
  object(plan.recipeFiles, "exact prospective executable bytes required");
  assert(Array.isArray(plan.immutableSharedFiles), "immutable shared helper receipts required");
  for (const row of plan.immutableSharedFiles) {
    object(row, "shared helper binding required");
    assert(typeof row.path === "string" && typeof row.sha256 === "string");
    assert(!isAbsolute(row.path) && !row.path.split(/[\\/]/u).includes(".."));
    assert.equal(
      sha(readFileSync(join(root, row.path))),
      row.sha256,
      `shared helper changed: ${row.path}`,
    );
  }
  for (const [path, expected] of Object.entries(plan.recipeFiles)) {
    assert(!isAbsolute(path) && !path.split(/[\\/]/u).includes(".."));
    assert(typeof expected === "string" && /^[0-9a-f]{64}$/u.test(expected));
    assert.equal(
      sha(readFileSync(join(root, path))),
      expected,
      `prospective recipe changed: ${path}`,
    );
  }
  assert.equal(plan.productPerformanceQualified, false);
  return { path: PROSPECTIVE_PLAN, sha256: sha(bytes), basePlanSha256: BASE_PLAN_SHA256 };
}
