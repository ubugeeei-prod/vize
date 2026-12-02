/** Runtime qualification for current-data L4 slot uses against frozen Babel. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  captureComponentChildPolicyContract,
  observeComponentChildPolicyCandidate,
} from "./jsx-component-reference-contract.ts";

const bytes = fs.readFileSync(
  new URL(
    "../../_fixtures/differential/jsx/component-child-policy-reference-20261203.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "5f2be60fa18262d494f9cbc578e3cd0470f326351db4ef22c63effafc356f28a",
);
const original = await captureComponentChildPolicyContract();
assert.deepEqual(original, JSON.parse(bytes.toString("utf8")));
let input = "";
for await (const chunk of process.stdin) input += chunk;
const candidates: { id: string; mapped: boolean; code: string }[] = JSON.parse(input);
assert.equal(candidates.length, 14);
assert.equal(
  new Set(candidates.map((candidate) => `${candidate.id}/${candidate.mapped}`)).size,
  14,
);
const actual = [];
for (const reference of original.cases) {
  for (const mapped of [false, true]) {
    const candidate = candidates.find(
      (candidate) => candidate.id === reference.id && candidate.mapped === mapped,
    );
    assert.ok(candidate);
    const expected = await observeComponentChildPolicyCandidate(candidate.code);
    actual.push({ ...candidate, actual: expected });
    // Preserve attempted modules and the complete observer before reporting a failure.
    process.stdout.write(`${JSON.stringify(actual.at(-1))}\n`);
    assert.deepEqual(expected, reference.expected, `${reference.id}/${mapped}`);
  }
}
