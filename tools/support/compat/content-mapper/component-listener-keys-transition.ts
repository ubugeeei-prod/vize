/** Remove the keys-only listener map before frozen emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/component-listener-keys.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "8e5deb1a730eb1e20bed40dc3a9e1013279facc4d990e0050f091e7a030bed1b",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.componentListenerKeysSource.v1");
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
export function beforeComponentListenerKeys(path: string, current: string): string {
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeComponentListenerKeysIn(current: string): string {
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
