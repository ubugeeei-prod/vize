/** Exact landed functional composition, without transferring historical native credit. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

type Identity = { bytes: number; sha256: string; wholeUtf8: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: Array<{ before: string; after: string }>;
};
type Record = {
  schema: string;
  beforeRevision: string;
  sourceRevision: string;
  sourceTree: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  preservedSourceRecords: Array<{ path: string; sha256: string }>;
  files: Entry[];
};
const root = new URL("../../../../", import.meta.url);
const paths = [
  "crates/vize_canon/src/virtual_ts/expressions.rs",
  "crates/vize_canon/src/virtual_ts/expressions/statements.rs",
  "crates/vize_canon/src/virtual_ts/expressions/statement_guard.rs",
];
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function authenticate(text: string, expected: Identity) {
  assert.equal(Buffer.byteLength(text), expected.bytes);
  assert.equal(sha(text), expected.sha256);
  assert.equal(text, expected.wholeUtf8);
}
function restore(current: string, entry: Entry): string {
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
  const raw = readFileSync(
    new URL("tests/_fixtures/tooling/landed-handler-composition-source.json", root),
    "utf8",
  );
  assert.equal(sha(raw), "7fdefb3668975fffe7d72f566fa41b0173a22f867b1deffec754e22e85e0e1fd");
  const value = JSON.parse(raw) as Record;
  assert.equal(value.schema, "vize.landedHandlerCompositionSource.v1");
  assert.equal(value.beforeRevision, "bc3582e5a7b4f1ac199e380dcf1fc9988de6746d");
  assert.equal(value.sourceRevision, "9f0ab457e58653b6d91c97bd7805ab1f0e7cf270");
  assert.equal(value.sourceTree, "0450d9fc870fa662f02f6080f00684276f0db1a4");
  assert.deepEqual(value.credit, { compiled: false, native: false, performance: false });
  assert.deepEqual(
    value.files.map((entry) => entry.path),
    paths,
  );
  assert.equal(value.preservedSourceRecords.length, 4);
  for (const previous of value.preservedSourceRecords)
    assert.equal(sha(readFileSync(new URL(previous.path, root), "utf8")), previous.sha256);
  for (const entry of value.files) {
    authenticate(entry.before.wholeUtf8, entry.before);
    assert.equal(restore(entry.after.wholeUtf8, entry), entry.before.wholeUtf8);
  }
  return (loaded = value);
}
function physical(directory: URL, path: string): string {
  const file = new URL(path, directory);
  assert.ok(lstatSync(file).isFile(), path);
  return readFileSync(file, "utf8");
}
export function landedHandlerCompositionSourceRecord(): Record {
  return structuredClone(record());
}
export function authenticateLandedHandlerCompositionPhysical(directory: URL = root): void {
  for (const entry of record().files) authenticate(physical(directory, entry.path), entry.after);
}
/** Old synthetic cones may omit both newly authenticated dependencies; mixed cones may not. */
export function authenticateLandedHandlerCompatibility(directory: URL = root): void {
  const entries = record().files;
  const absent = entries.slice(1).map((entry) => {
    try {
      lstatSync(new URL(entry.path, directory));
      return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
      throw error;
    }
  });
  if (absent.every(Boolean)) return;
  if (
    entries.every((entry) => {
      try {
        return physical(directory, entry.path) === entry.before.wholeUtf8;
      } catch {
        return false;
      }
    })
  )
    return;
  authenticateLandedHandlerCompositionPhysical(directory);
}
export function beforeLandedHandlerComposition(
  path: string,
  current: string,
  directory: URL = root,
): string {
  const entry = record().files.find((entry) => entry.path === path);
  if (!entry || sha(current) !== entry.after.sha256) return current;
  authenticateLandedHandlerCompositionPhysical(directory);
  return restore(current, entry);
}
