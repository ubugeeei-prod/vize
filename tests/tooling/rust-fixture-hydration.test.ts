import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const yaml = createRequire(import.meta.url)("yaml");
const action = yaml.parse(
  readFileSync(
    new URL("../../.github/actions/test-rust-workspace-differential/action.yml", import.meta.url),
    "utf8",
  ),
);
const hydration = action.runs.steps.find(
  (step: { name?: string }) => step.name === "Hydrate pinned Element Plus fixture",
);
const hydrationCommand =
  "node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus";

void test("shared native consumers hydrate the pinned fixture before any test", () => {
  const nativeRecipe = readFileSync(
    new URL("../../tools/support/compat/github/native-syntax-semantics.sh", import.meta.url),
    "utf8",
  );
  assert(hydration, "an uninitialized fixture otherwise resolves the parent repository HEAD");
  assert.equal(action.runs.steps[0], hydration);
  assert.equal(hydration.if, undefined, "archive-backed consumers also require the fixture");
  assert.equal(hydration.shell, "bash");
  assert.equal(
    hydration.run.trim(),
    nativeRecipe.split("\n").find((line) => line.startsWith("node tools/support/compat/fixtures/")),
  );
});

void test("shared hydration delegates exact-pin enforcement to fixture-fetch", () => {
  assert(hydration, "shared Rust tests require the pinned fixture");
  assert.equal(hydration.run.trim(), hydrationCommand);
  const behavior = readFileSync(new URL("./fixture-fetch.test.ts", import.meta.url), "utf8");
  assert.match(behavior, /fetch materializes the pinned revision/);
  assert.match(behavior, /fetch repairs a drifted fixture checkout/);
  assert.match(behavior, /foreign fixture content is reported and never overwritten/);
});
