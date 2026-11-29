/** Exact generic factory composition before unchanged bound-context source custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { beforeActualConstructorWitness } from "./actual-constructor-witness-transition.ts";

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
  preservedSourceRecords: Array<{ path: string; sha256: string }>;
  files: Entry[];
};
const root = new URL("../../../../", import.meta.url);
const sourceRecord = "tests/_fixtures/tooling/generic-bound-factory-source.json";
const sourceSha = "f6ab00d7a20c4316cceacda4179222462bcfafde05545262c852ac709f087850";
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
  assert.equal(value.schema, "vize.genericBoundFactorySource.v1");
  assert.equal(value.beforeSourceRevision, "47a3407757db9d0809eedd4c0b92872a7c87ae45");
  assert.equal(value.sourceRevision, "d60b8f8b9e8ff76bf392e2747a49195e911c8428");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    value.files.map((entry) => entry.path),
    [
      "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs",
      "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
    ],
  );
  assert.deepEqual(value.preservedSourceRecords, [
    {
      "path": "tests/_fixtures/tooling/bound-constructor-context-source.json",
      "sha256": "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92",
    },
    {
      "path": "tests/_fixtures/tooling/generic-constructor-bound-emits.json",
      "sha256": "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b",
    },
  ]);
  for (const previous of value.preservedSourceRecords) {
    assert.equal(
      identity(readFileSync(new URL(previous.path, root), "utf8")).sha256,
      previous.sha256,
    );
  }
  for (const entry of value.files) {
    assert.equal(restore(entry.path, entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
  }
  return (loaded = value);
}

export function genericBoundFactorySourceRecord(): Record {
  return structuredClone(record());
}
export function authenticateGenericBoundFactoryPhysical(directory: URL = root): void {
  for (const entry of record().files) {
    const file = new URL(entry.path, directory);
    assert.ok(lstatSync(file).isFile(), entry.path);
    authenticate(
      beforeActualConstructorWitness(entry.path, readFileSync(file, "utf8"), directory),
      entry.after,
    );
  }
}
export function beforeGenericBoundFactory(
  path: string,
  current: string,
  directory: URL = root,
): string {
  current = beforeActualConstructorWitness(path, current, directory);
  const entry = record().files.find((entry) => entry.path === path);
  if (!entry || identity(current).sha256 !== entry.after.sha256) return current;
  authenticateGenericBoundFactoryPhysical(directory);
  return restore(path, current, entry);
}
