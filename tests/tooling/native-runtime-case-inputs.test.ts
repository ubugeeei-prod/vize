import assert from "node:assert/strict";
import { test } from "node:test";
import { planNativeRuntime } from "../../.x/support/compat/github/plan-native-runtime.ts";

test("shared case capture changes qualify every native runtime group", () => {
  const all = planNativeRuntime([]);
  for (const file of [
    "job-test-cases.ts",
    "rust-test-cases.ts",
    "js-test-cases.ts",
    "test-cases.ts",
    "test-case-reporter.ts",
    "reporters/job.sh",
    "reporters/js.sh",
  ])
    assert.deepEqual(planNativeRuntime([".x/support/compat/github/" + file]), all, file);
});

test("adjacent documentation does not select native runtime products", () => {
  for (const file of ["rust-test-cases.notes.md", "test-case-reporter.ts.backup", "README.md"])
    assert.equal(planNativeRuntime([".x/support/compat/github/" + file]).run, false, file);
});
