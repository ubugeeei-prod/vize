/** Exact context plumbing before the unchanged bound-constructor emitter record. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { beforeGenericBoundFactory } from "./generic-bound-factory-transition.ts";

type Identity = { bytes: number; sha256: string; wholeUtf8: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: Array<{ before: string; after: string }>;
};
type Record = {
  schema: string;
  beforeSourceRevision: string;
  sourceRevision: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  preservedSourceRecord: { path: string; sha256: string };
  files: Entry[];
};
const root = new URL("../../../../", import.meta.url);
const sourceRecord = "tests/_fixtures/tooling/bound-constructor-context-source.json";
const sourceSha = "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92";
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function authenticate(text: string, expected: Identity) {
  assert.deepEqual(identity(text), { bytes: expected.bytes, sha256: expected.sha256 });
  assert.equal(text, expected.wholeUtf8);
}
function restore(path: string, current: string, entry: Entry) {
  assert.equal(path, entry.path);
  authenticate(current, entry.after);
  for (const hunk of entry.hunks) {
    assert.ok(hunk.before && hunk.after && hunk.before !== hunk.after);
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  authenticate(current, entry.before);
  return current;
}
let loaded: Record | undefined;
function record(): Record {
  if (loaded) return loaded;
  const raw = readFileSync(new URL(sourceRecord, root), "utf8");
  assert.equal(identity(raw).sha256, sourceSha);
  const value = JSON.parse(raw) as Record;
  assert.equal(value.schema, "vize.boundConstructorContextSource.v1");
  assert.equal(value.beforeSourceRevision, "c79bc96e1ae268dad32475821405d839085c4a57");
  assert.equal(value.sourceRevision, "0375fbefe4342ad6a77a9cfa0cf5cc66978b4937");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    value.files.map((entry) => entry.path),
    [
      "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs",
      "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
    ],
  );
  assert.deepEqual(value.preservedSourceRecord, {
    path: "tests/_fixtures/tooling/generic-constructor-bound-emits.json",
    sha256: "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b",
  });
  assert.equal(
    identity(readFileSync(new URL(value.preservedSourceRecord.path, root), "utf8")).sha256,
    value.preservedSourceRecord.sha256,
  );
  for (const entry of value.files) {
    assert.equal(restore(entry.path, entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
    // This refactor moves fields, never generated text, diagnostics or guards.
    const strings = (text: string) => text.match(/"(?:[^"\\]|\\.)*"/gu);
    assert.deepEqual(strings(entry.after.wholeUtf8), strings(entry.before.wholeUtf8));
  }
  return (loaded = value);
}

export function boundConstructorContextSourceRecord(): Record {
  return structuredClone(record());
}
export function authenticateBoundConstructorContextPhysical(directory: URL = root): void {
  for (const entry of record().files) {
    const file = new URL(entry.path, directory);
    assert.ok(lstatSync(file).isFile(), entry.path);
    authenticate(
      beforeGenericBoundFactory(entry.path, readFileSync(file, "utf8"), directory),
      entry.after,
    );
  }
}
export function beforeBoundConstructorContext(
  path: string,
  current: string,
  directory: URL = root,
): string {
  current = beforeGenericBoundFactory(path, current, directory);
  const entry = record().files.find((entry) => entry.path === path);
  if (!entry || identity(current).sha256 !== entry.after.sha256) return current;
  authenticateBoundConstructorContextPhysical(directory);
  return restore(path, current, entry);
}
