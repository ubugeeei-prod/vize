/** Actual candidate behavior compared with the original complete Babel packet. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import {
  captureResolvedAssetReference,
  observeResolvedAssetCandidate,
} from "./jsx-resolved-asset-reference.ts";
const bytes = fs.readFileSync(
  new URL(
    "../../_fixtures/differential/jsx/resolved-asset-runtime-reference-20261203.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "e8c77b318c5d4adff25dd81d70db1a83c50b486c08a7d9e1db6bb0d08faef971",
);
const original = await captureResolvedAssetReference();
assert.deepEqual(original, JSON.parse(bytes.toString("utf8")));
let input = "";
for await (const chunk of process.stdin) input += chunk;
const candidates: { id: string; mapped: boolean; code: string }[] = JSON.parse(input);
assert.equal(candidates.length, 16);
assert.equal(new Set(candidates.map((c) => `${c.id}/${c.mapped}`)).size, 16);
for (const entry of original.cases)
  for (const mapped of [false, true]) {
    const candidate = candidates.find((c) => c.id === entry.id && c.mapped === mapped);
    assert.ok(candidate);
    const actual = await observeResolvedAssetCandidate(candidate.code);
    process.stdout.write(`${JSON.stringify({ ...candidate, actual })}\n`);
    assert.deepEqual(actual, entry.expected, `${entry.id}/${mapped}`);
  }
