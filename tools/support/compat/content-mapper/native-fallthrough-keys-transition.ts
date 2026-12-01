/** Remove the native-surface shortcut of the fallthrough key walk before frozen emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  beforeFallthroughKeyWitness,
  beforeFallthroughKeyWitnessIn,
} from "./fallthrough-key-witness-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/native-fallthrough-keys.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "ea0ef3aa6ee3a0cda7e42f3ba033859ec93361f857b0e651038ffc0a5b88f376",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.nativeFallthroughKeysSource.v1");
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
export function beforeNativeFallthroughKeys(path: string, current: string): string {
  current = beforeFallthroughKeyWitness(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeNativeFallthroughKeysIn(current: string): string {
  current = beforeFallthroughKeyWitnessIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
