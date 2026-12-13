import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

const bytes = fs.readFileSync(
  new URL("../_fixtures/tooling/native-function-slot-navigation-14788.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(bytes).digest("hex"),
  "3297cdf9357a067e5fffa953cc36f2b7e75ca959c80c160e57b21d07cc1c2fc1",
);
const record = JSON.parse(bytes.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  modules: {
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  }[];
};
assert.equal(record.schema, "vize.nativeFunctionalSlotNavigationSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });

const identity = (source: string) => ({
  bytes: Buffer.byteLength(source),
  sha256: createHash("sha256").update(source).digest("hex"),
});

/**
 * Restore only the three complete observed ecosystem modules for historical
 * source custody. The caller's existing path rule is the only normalization.
 * Unknown bodies retain their bytes so the original whole-source assertion
 * rejects unrecorded changes. This adapter grants no native or performance credit.
 */
export function beforeNativeFunctionSlotNames(
  source: string,
  historicalPaths: (source: string) => string,
): string {
  const observed = historicalPaths(source);
  const after = identity(observed);
  const entry = record.modules.find((entry) => entry.after.sha256 === after.sha256);
  if (!entry) return source;
  assert.deepEqual(after, entry.after);
  let previous = observed;
  for (const hunk of entry.hunks) {
    assert.equal(previous.split(hunk.after).length, 2);
    previous = previous.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(previous), entry.before);
  return previous;
}
