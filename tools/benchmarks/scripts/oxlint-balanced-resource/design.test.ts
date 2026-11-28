import assert from "node:assert/strict";
import { test } from "node:test";
import { designManifest, schedule, validateDesign } from "./design.ts";

test("fixed Williams schedule balances pair condition, process source and first-order within-row carryover", () => {
  validateDesign();
  const manifest = designManifest();
  assert.equal(manifest.blocks.length, 32);
  assert.equal(
    manifest.blocks.flatMap((block) => block.variants).length + manifest.spec.warmups.length,
    264,
  );
  assert.deepEqual(designManifest(), manifest);
});
test("missing or duplicated conditions refuse rather than collect an unbalanced cohort", () => {
  assert.throws(() => validateDesign(schedule().slice(1)));
  const blocks = [...schedule()];
  const first = blocks[0];
  assert.ok(first);
  blocks[0] = { ...first, conditions: ["AA", "AA", "BB", "BA"] };
  assert.throws(() => validateDesign(blocks));
});
