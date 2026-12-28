/** Rewind only the exact shared usage contracts before frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { roleFolderPath } from "../../role-move-source.ts";
import { slotInference } from "./library-slot-inference-transition.ts";
type Identity = { bytes: number; sha256: string };
export type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/shared-usage-contracts.json", import.meta.url),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "bccc0ebe6c3af9059c2fbc4864a8ee3ba37b85b95365445f826928f741f31971",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.sharedUsageContractsSource.v1");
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
export function beforeSharedUsageContracts(path: string, text: string): string {
  const inference = slotInference.files.find((entry) => entry.path === roleFolderPath(path));
  if (inference) text = restore(text, inference);
  const entry = record.files.find((entry) => entry.path === path);
  return entry ? restore(text, entry) : text;
}
export function beforeSharedUsageContractsIn(text: string): string {
  text = slotInference.compiledPreambles.reduce(restore, text);
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), text);
}
