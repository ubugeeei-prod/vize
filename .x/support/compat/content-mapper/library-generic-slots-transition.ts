/** Remove the reported library slot helper successor before frozen emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeInstalledWrapperProps } from "./installed-wrapper-props-transition.ts";
import { beforeExtraFallthroughKeysIn } from "./extra-fallthrough-keys-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/library-generic-slots-14178.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "c4bc8f3fc0323699d9ce99e335d43a767254de9390fd0e884e41edf72c727b03",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.libraryGenericSlotSource.v1");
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
export function beforeLibraryGenericSlots(path: string, current: string): string {
  current = beforeInstalledWrapperProps(path, current);
  const entry = record.files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
export function beforeLibraryGenericSlotsIn(current: string): string {
  current = beforeExtraFallthroughKeysIn(current);
  return record.compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
