/** Exact eight-file witness admission before immutable historical source guards. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import {
  authenticateLandedHandlerCompatibility,
  beforeLandedHandlerComposition,
} from "./landed-handler-composition.ts";

type Identity = { bytes: number; sha256: string; wholeUtf8: string };
type Physical = { path: string; after: Identity };
type Entry = Physical & {
  beforeSourceRevision: string;
  before: Identity;
  hunks: Array<{ before: string; after: string }>;
};
type SourceRecord = {
  schema: string;
  sourceRevision: string;
  sourceTree: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  preservedSourceRecords: Array<{ path: string; sha256: string }>;
  files: Entry[];
  physicalDependencies: Array<Physical & { introduced: boolean }>;
};
const root = new URL("../../../../", import.meta.url);
const recordPath = "tests/_fixtures/tooling/actual-constructor-witness-source.json";
const recordSha = "a4bdc5153e504a5d95b4a0e2e7d56936b001443e162411326e9e441ca5debb45";
const paths = [
  "crates/vize_canon/src/virtual_ts/expressions.rs",
  "crates/vize_canon/src/virtual_ts/expressions/callback_prop_resolution.rs",
  "crates/vize_canon/src/virtual_ts/expressions/component_props.rs",
  "crates/vize_canon/src/virtual_ts/expressions/props_literal/prop_entry.rs",
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs",
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance.rs",
  "crates/vize_canon/src/virtual_ts/expressions/constructor_inference.rs",
  "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference/bound_instance/arguments.rs",
];
const preserved = [
  {
    path: "tests/_fixtures/tooling/generic-bound-factory-source.json",
    sha256: "f6ab00d7a20c4316cceacda4179222462bcfafde05545262c852ac709f087850",
  },
  {
    path: "tests/_fixtures/tooling/bound-constructor-context-source.json",
    sha256: "a520f29060ea066ae3000a5f4885a5c5219e8d3ef2dc31d2ad118bee75dead92",
  },
  {
    path: "tests/_fixtures/tooling/generic-constructor-bound-emits.json",
    sha256: "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b",
  },
];
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function authenticate(text: string, expected: Identity) {
  assert.deepEqual(identity(text), { bytes: expected.bytes, sha256: expected.sha256 });
  assert.equal(text, expected.wholeUtf8);
}
function restore(current: string, entry: Entry) {
  authenticate(current, entry.after);
  for (const hunk of entry.hunks) {
    assert.ok(hunk.before && hunk.after && hunk.before !== hunk.after);
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  authenticate(current, entry.before);
  return current;
}
let loaded: SourceRecord | undefined;
function record(): SourceRecord {
  if (loaded) return loaded;
  const raw = readFileSync(new URL(recordPath, root), "utf8");
  assert.equal(identity(raw).sha256, recordSha);
  const value = JSON.parse(raw) as SourceRecord;
  assert.equal(value.schema, "vize.actualConstructorWitnessSource.v1");
  assert.equal(value.sourceRevision, "958ac7edac810595d543622d77ba0c2e63fdc19d");
  assert.equal(value.sourceTree, "abcc64e99ee38b69e2e8c36ea31a3a1a8d9fe9a8");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    value.files.map((entry) => entry.path),
    paths.slice(0, 6),
  );
  assert.deepEqual(
    value.physicalDependencies.map((entry) => entry.path),
    paths.slice(6),
  );
  assert.deepEqual(value.preservedSourceRecords, preserved);
  for (const previous of preserved) {
    assert.equal(
      identity(readFileSync(new URL(previous.path, root), "utf8")).sha256,
      previous.sha256,
    );
  }
  for (const entry of value.files) {
    assert.equal(
      entry.beforeSourceRevision,
      entry.path === paths[0]
        ? "a2eef55c2e3638a1c40c97d3d382b5c44ee97601"
        : "cad189fefb1193629dfc7a22db633a3c3ba3e285",
    );
    assert.equal(restore(entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
  }
  for (const entry of value.physicalDependencies) {
    assert.equal(entry.introduced, true);
    assert.equal("before" in entry, false);
    authenticate(entry.after.wholeUtf8, entry.after);
  }
  return (loaded = value);
}
export function actualConstructorWitnessSourceRecord(): SourceRecord {
  return structuredClone(record());
}
export function authenticateActualConstructorWitnessPhysical(directory: URL = root): void {
  authenticateLandedHandlerCompatibility(directory);
  for (const entry of [...record().files, ...record().physicalDependencies]) {
    const file = new URL(entry.path, directory);
    assert.ok(lstatSync(file).isFile(), entry.path);
    authenticate(
      beforeLandedHandlerComposition(entry.path, readFileSync(file, "utf8"), directory),
      entry.after,
    );
  }
}
export function beforeActualConstructorWitness(
  path: string,
  current: string,
  directory: URL = root,
): string {
  current = beforeLandedHandlerComposition(path, current, directory);
  const entry = record().files.find((entry) => entry.path === path);
  if (!entry || identity(current).sha256 !== entry.after.sha256) return current;
  authenticateActualConstructorWitnessPhysical(directory);
  return restore(current, entry);
}
