/** Current-data L4 output observed against immutable original Babel behavior. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  captureRetainedSlotPolicyContract,
  observeComponentChildPolicyCandidate,
} from "./jsx-component-reference-contract.ts";
const bytes = fs.readFileSync(
  new URL(
    "../../_fixtures/differential/jsx/retained-slot-values-reference-20261203.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "713ae3f233bb872d4feaca0bd3e8951c90018c69ed21bc7aaed7cc3d9e9263bf",
);
const original = await captureRetainedSlotPolicyContract();
assert.deepEqual(original, JSON.parse(bytes.toString("utf8")));
let input = "";
for await (const chunk of process.stdin) input += chunk;
const candidates: { id: string; mapped: boolean; code: string }[] = JSON.parse(input);
assert.equal(candidates.length, 6);
assert.equal(new Set(candidates.map((c) => `${c.id}/${c.mapped}`)).size, 6);
for (const reference of original.cases)
  for (const mapped of [false, true]) {
    const candidate = candidates.find((c) => c.id === reference.id && c.mapped === mapped);
    assert.ok(candidate);
    const actual = await observeComponentChildPolicyCandidate(candidate.code);
    process.stdout.write(`${JSON.stringify({ ...candidate, actual })}\n`);
    assert.deepEqual(actual, reference.expected, `${reference.id}/${mapped}`);
  }
