/** Restore the inline generic fallthrough key witness before frozen helper custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  beforeComponentListenerKeys,
  beforeComponentListenerKeysIn,
} from "./component-listener-keys-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/fallthrough-key-witness.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "f0ed0802bbc05e787c2da25a9878be7cfc2eb5ef957c08286243f01a94cec616",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.fallthroughKeyWitnessSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function restore(current: string, entry: Entry): string {
  if (identity(current).sha256 !== entry.after.sha256) return current;
  assert.deepEqual(identity(current), entry.after);
  for (const hunk of entry.hunks) {
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before);
  return current;
}
export function beforeFallthroughKeyWitness(path: string, current: string): string {
  current = beforeComponentListenerKeys(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeFallthroughKeyWitnessIn(current: string): string {
  current = beforeComponentListenerKeysIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
