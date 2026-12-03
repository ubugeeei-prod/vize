import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PREWORK_CAPS_MINUTES, requirePreworkBudget } from "./prework.ts";

test("every actual prework action/control has its fixed cumulative cap before the same25minute cutoff", () => {
  const workflow = readFileSync(
    new URL("../../.github/workflows/pr-performance-observation.yml", import.meta.url),
    "utf8",
  );
  assert.equal(
    Object.values(PREWORK_CAPS_MINUTES).reduce((a, b) => a + b, 0),
    19,
  );
  for (const [id, minutes] of Object.entries(PREWORK_CAPS_MINUTES)) {
    const start = workflow.indexOf(`id: ${id}\n`);
    assert(start >= 0, `missing actual ${id}`);
    const next = workflow.indexOf("\n      - ", start),
      body = workflow.slice(start, next < 0 ? undefined : next);
    assert.match(body, new RegExp(`timeout-minutes: ${minutes}(?:\\n|$)`, "u"));
    requirePreworkBudget(id, 1000, 1000_000);
    requirePreworkBudget(id, 1000, 1000_000 + (25 - minutes) * 60_000);
    assert.throws(() => requirePreworkBudget(id, 1000, 1000_000 + (25 - minutes) * 60_000 + 1));
  }
  for (const stage of ["validate", "install", "strict-controls", "kernel-controls"])
    assert(workflow.includes(`node .qualification/formatter-audit/prework.ts ${stage}`));
});
test("expired future malformed and unregistered prework requests refuse without effects", () => {
  for (const values of [
    ["install", 1000, 1000_000 + 25 * 60_000],
    ["install", 1000, 999999],
    ["install", 0, 1000],
    ["install", NaN, 1000],
    ["install", 1000, Infinity],
    ["unregistered", 1000, 1000_000],
  ] as const)
    assert.throws(() => requirePreworkBudget(values[0], values[1], values[2]));
});
