/** Invert only authenticated shared DOM helpers before frozen emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  beforeIslandRawProps,
  beforeIslandRawPropsIn,
} from "./island-raw-props-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/dom-property-shared-types.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "ec9d5a7930e7e2db4cc90f8234abf0ae0a4c51d939203a2034fdc9c6969da464",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.domPropertySharedTypesSource.v1");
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
export function beforeDomPropertySharedTypes(path: string, current: string): string {
  current = beforeIslandRawProps(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeDomPropertySharedTypesIn(current: string): string {
  current = beforeIslandRawPropsIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
