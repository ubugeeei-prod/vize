/** Rewind only the exact fallthrough spread guard successor before frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  beforeSharedUsageContracts,
  beforeSharedUsageContractsIn,
} from "./shared-usage-contracts-transition.ts";
type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/fallthrough-spread-values.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "40c16c09fec52d285c131f7b594dd0335860c8e4d79e4f88cb49c04ceea3c007",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.fallthroughSpreadValuesSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function restore(text: string, entry: Entry): string {
  if (identity(text).sha256 !== entry.after.sha256) return text;
  assert.deepEqual(identity(text), entry.after);
  for (const hunk of entry.hunks) {
    assert.equal(text.split(hunk.after).length, 2);
    text = text.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(text), entry.before);
  return text;
}
export function beforeFallthroughSpreadValues(path: string, text: string): string {
  text = beforeSharedUsageContracts(path, text);
  const entry = record.files.find((entry) => entry.path === path);
  return entry ? restore(text, entry) : text;
}
export function beforeFallthroughSpreadValuesIn(text: string): string {
  text = beforeSharedUsageContractsIn(text);
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), text);
}
