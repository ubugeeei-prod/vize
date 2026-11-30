/** Invert the island raw-props guard before frozen emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeJsxRequiredKeys, beforeJsxRequiredKeysIn } from "./jsx-required-keys-transition.ts";

import { beforeWrapperProps, beforeWrapperPropsIn } from "./wrapper-props-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/island-raw-props.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "7d22f5e45d073cd2c46b18524e8f3283be73cf7d220e8b4a4c17add55933afa6",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.islandRawPropsSource.v1");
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
export function beforeIslandRawProps(path: string, current: string): string {
  current = beforeWrapperProps(path, current);
  current = beforeJsxRequiredKeys(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeIslandRawPropsIn(current: string): string {
  current = beforeWrapperPropsIn(current);
  current = beforeJsxRequiredKeysIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
