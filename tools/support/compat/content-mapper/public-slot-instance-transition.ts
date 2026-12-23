/** Authenticate only the exact public-instance producer edits before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
type Identity = { bytes: number; sha256: string };
type SourceRecord = {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};

function readRecord(name: string, digest: string, schema: string): SourceRecord {
  const raw = readFileSync(new URL(`../../../../tests/_fixtures/tooling/${name}`, import.meta.url));
  assert.equal(sha(raw), digest);
  const record = JSON.parse(raw.toString()) as SourceRecord;
  assert.equal(record.schema, schema);
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  return record;
}

// Newest first: each record's predecessor is the next record's successor.
const records = [
  readRecord(
    "union-props-instance-source.json",
    "a7014ebe115992fbd4741d5d6d5a5fcb9e48b986f40e90ef7eccb5e324c8843f",
    "vize.unionPropsInstanceSource.v1",
  ),
  readRecord(
    "public-slot-instance-source-14922.json",
    "1cc86cc904421518ed14499656d6d7805cf03dcc1d4afcd00aa5c3f08e40358a",
    "vize.publicSlotInstanceSource.v1",
  ),
];

export function beforePublicSlotInstance(path: string, current: string): string {
  return records.reduce((source, record) => beforeRecord(record, path, source), current);
}

function beforeRecord(record: SourceRecord, path: string, current: string): string {
  if (path !== record.path || sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  for (const hunk of record.hunks) {
    assert.notEqual(hunk.after, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}
