import assert from "node:assert/strict";
import test from "node:test";
import { permutations, planFor, summarizeEndpoint } from "./balanced.ts";
test("every treatment occupies every position twice per fixed block", () => {
  assert.equal(new Set(permutations.map((order) => order.join(","))).size, 6);
  for (const phase of ["a1", "a2", "b"])
    for (let position = 0; position < 3; position++)
      assert.equal(permutations.filter((order) => order[position] === phase).length, 2);
  assert.equal(planFor(3).length, 18);
  assert.equal(planFor(4).length, 24);
});
test("all raw trials are required and non-finite or zero endpoints refuse", () => {
  const rows = Array.from({ length: 18 }, () => ({ a1: 10, a2: 10, b: 9 }));
  assert.throws(() => summarizeEndpoint(rows.slice(1), 3));
  for (const invalid of [0, -1, NaN, Infinity])
    assert.throws(() => summarizeEndpoint([{ a1: invalid, a2: 10, b: 9 }, ...rows.slice(1)], 3));
});
test("a known regression remains held with a perfect same-binary control", () => {
  const result = summarizeEndpoint(
    Array.from({ length: 18 }, () => ({ a1: 10, a2: 10, b: 11 })),
    3,
  );
  assert.equal(result.sameBinaryMedianRatio, 1);
  assert.ok(result.upper95 > 1);
  assert.equal(result.eligibleForParentReview, false);
});
test("uncertainty can hold an improved central estimate", () => {
  const rows = [8, 9.5, 11.9].flatMap((b) =>
    Array.from({ length: 6 }, () => ({ a1: 10, a2: 10, b })),
  );
  const result = summarizeEndpoint(rows, 3);
  assert.ok(result.geometricMeanRatio < 1);
  assert.ok(result.upper95 > 1);
  assert.equal(result.eligibleForParentReview, false);
});
test("constant quantized parity or improvement cannot qualify degenerate uncertainty", () => {
  for (const b of [9, 10]) {
    const result = summarizeEndpoint(
      Array.from({ length: 18 }, () => ({ a1: 10, a2: 10, b })),
      3,
    );
    assert.equal(result.standardError, 0);
    assert.equal(result.inferenceAdmitted, false);
    assert.equal(result.eligibleForParentReview, false);
    assert.equal(result.uncertaintyHold, "non-finite or degenerate block uncertainty");
  }
});
test("a nondegenerate improvement qualifies only when its uncertainty upper bound is below one", () => {
  const rows = [7, 7.5, 8].flatMap((b) => Array.from({ length: 6 }, () => ({ a1: 10, a2: 10, b })));
  const result = summarizeEndpoint(rows, 3);
  assert.ok(result.standardError > 0);
  assert.ok(result.upper95 < 1);
  assert.equal(result.inferenceAdmitted, true);
  assert.equal(result.eligibleForParentReview, true);
});
