/** Restore the extracting native attribute names before frozen helper custody. */
import { recordedSource } from "./reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  beforeNativeFallthroughKeys,
  beforeNativeFallthroughKeysIn,
} from "./native-fallthrough-keys-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/native-attribute-names.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "fe243cf71584788a45418f3604f98c56b74e96bc6d69216eae2874ea2ab9e553",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.nativeAttributeNamesSource.v1");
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
export function beforeNativeAttributeNames(path: string, current: string): string {
  current = beforeNativeFallthroughKeys(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeNativeAttributeNamesIn(current: string): string {
  current = beforeNativeFallthroughKeysIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
/** A repository file as this layer's predecessors certified it. */
export function readBeforeNativeAttributeNames(root: string, path: string): string {
  return beforeNativeAttributeNames(
    path,
    readFileSync(recordedSource(path, pathToFileURL(`${root}/`)), "utf8"),
  );
}
