/** Authenticate the physical Rust/SDK layout before restoring its source predecessors. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

type Identity = { bytes: number; sha256: string; wholeUtf8: string };
type PhysicalOwner = { path: string; after: Identity };
type Entry = PhysicalOwner & {
  before: Identity;
  hunks: Array<{ before: string; after: string }>;
};
type LayoutRecord = {
  schema: string;
  issue: number;
  pullRequest: number;
  beforeSourceRevision: string;
  sourceRevision: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  preservedSourceRecords: Array<{ path: string; sha256: string }>;
  files: Entry[];
  physicalDependencies: PhysicalOwner[];
};

const repository = new URL("../../../../", import.meta.url);
const recordPath =
  "tests/_fixtures/tooling/component-intersection-qualification-layout-13689-source.json";
const recordSha = "262b9cc31c86874896ee49de7d653d8732e11128230f2cc4b8dfcbb087bb7def";
const paths = [
  "crates/vize_canon/src/virtual_ts/generated_names.rs",
  "crates/vize_canon/src/virtual_ts/generator.rs",
  "npm/cli/virtual-ts.d.ts",
  "npm/cli/virtual-ts.d.mts",
  "npm/cli/virtual-ts.d.cts",
  "npm/cli/package.json",
];
const dependencies = [
  "crates/vize_canon/src/virtual_ts/generated_names/component_helpers.rs",
  "crates/vize_canon/src/virtual_ts/generated_names/tests.rs",
  "crates/vize_canon/src/virtual_ts/generator/name_bindings.rs",
  "npm/cli/virtual-ts-component-props.d.ts",
  "npm/cli/virtual-ts-component-props.d.cts",
  "npm/cli/scripts/component-usage-exports.ts",
  "npm/cli/scripts/generate-content-mapper-types.ts",
];
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function authenticate(text: string, expected: Identity): void {
  assert.deepEqual(identity(text), { bytes: expected.bytes, sha256: expected.sha256 });
  assert.equal(text, expected.wholeUtf8);
}
function restore(current: string, entry: Entry): string {
  authenticate(current, entry.after);
  for (const hunk of entry.hunks) {
    assert.ok(hunk.before && hunk.after && hunk.before !== hunk.after);
    assert.equal(current.split(hunk.after).length, 2, `one layout hunk: ${entry.path}`);
    current = current.replace(hunk.after, () => hunk.before);
  }
  authenticate(current, entry.before);
  return current;
}

let loaded: LayoutRecord | undefined;
function record(): LayoutRecord {
  if (loaded) return loaded;
  const raw = readFileSync(new URL(recordPath, repository), "utf8");
  assert.equal(identity(raw).sha256, recordSha, "immutable qualification layout record");
  const value = JSON.parse(raw) as LayoutRecord;
  assert.equal(value.schema, "vize.componentIntersectionQualificationLayoutSource.v1");
  assert.equal(value.issue, 13689);
  assert.equal(value.pullRequest, 13912);
  assert.equal(value.beforeSourceRevision, "6a4cb592d6025390db3b1c7bb109566526aff3ea");
  assert.equal(value.sourceRevision, "9a0e34bd132d047293551c692c5163f658c50920");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    value.files.map((entry) => entry.path),
    paths,
  );
  assert.deepEqual(
    value.physicalDependencies.map((entry) => entry.path),
    dependencies,
  );
  assert.equal(value.preservedSourceRecords.length, 5);
  for (const previous of value.preservedSourceRecords)
    assert.equal(
      identity(readFileSync(new URL(previous.path, repository), "utf8")).sha256,
      previous.sha256,
      `unchanged source record: ${previous.path}`,
    );
  for (const entry of value.files) {
    authenticate(entry.before.wholeUtf8, entry.before);
    assert.equal(restore(entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
  }
  for (const entry of value.physicalDependencies) authenticate(entry.after.wholeUtf8, entry.after);
  loaded = value;
  return value;
}

/** The observer cannot change the authority used by subsequent inverses. */
export function componentIntersectionLayoutSourceRecord(): LayoutRecord {
  return structuredClone(record());
}

/** Every current owner is a real file with its whole authenticated body, including new leaves. */
export function authenticateComponentIntersectionLayoutPhysical(root: URL = repository): void {
  const value = record();
  for (const entry of [...value.files, ...value.physicalDependencies]) {
    const path = new URL(entry.path, root);
    assert.ok(lstatSync(path).isFile(), `physical layout owner: ${entry.path}`);
    authenticate(readFileSync(path, "utf8"), entry.after);
  }
}

let producerLoaded: { files: Entry[] } | undefined;
function producerRecord(): { files: Entry[] } {
  if (producerLoaded) return producerLoaded;
  const raw = readFileSync(
    new URL("tests/_fixtures/tooling/component-usage-producer-source.json", repository),
    "utf8",
  );
  assert.equal(
    identity(raw).sha256,
    "87e1f048291c04a61127db79ff879eaa8bff97bad4e28de817d7b9987230edc8",
  );
  const value = JSON.parse(raw);
  assert.equal(value.schema, "vize.componentUsageProducerSource.v1");
  assert.equal(value.beforeSourceRevision, "6a4cb592d6025390db3b1c7bb109566526aff3ea");
  assert.equal(value.sourceRevision, "9a0e34bd132d047293551c692c5163f658c50920");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(value.preservedLayoutRecord, { path: recordPath, sha256: recordSha });
  assert.deepEqual(
    value.files.map((entry: Entry) => entry.path),
    ["npm/cli/scripts/generate-content-mapper-types.ts"],
  );
  const physical = record().physicalDependencies.find(
    (entry) => entry.path === value.files[0].path,
  )!;
  assert.deepEqual(value.files[0].after, physical.after);
  assert.equal(
    restore(value.files[0].after.wholeUtf8, value.files[0]),
    value.files[0].before.wholeUtf8,
  );
  return (producerLoaded = value);
}

export function componentUsageProducerSourceRecord(): { files: Entry[] } {
  return structuredClone(producerRecord());
}

/** Unknown or historical images remain subject to their existing owning gates. */
export function beforeComponentIntersectionLayoutSource(path: string, current: string): string {
  const entry = [...record().files, ...producerRecord().files].find((entry) => entry.path === path);
  if (!entry || identity(current).sha256 !== entry.after.sha256) return current;
  authenticateComponentIntersectionLayoutPhysical();
  return restore(current, entry);
}
