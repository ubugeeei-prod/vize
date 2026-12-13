/** Rewind only the exact contributor helper successor before frozen custody. */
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
  new URL(
    "../../../../tests/_fixtures/tooling/contributor-template-contracts-14763.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "0be95b6930e2b3bb83c85bd353d94ef76734e64ef1039475b23775ae4e9e7547",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.contributorTemplateContractsSource.v1");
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
export function beforeContributorTemplateContracts(path: string, text: string): string {
  const entry = record.files.find((entry) => entry.path === path);
  return entry ? restore(text, entry) : text;
}
export function beforeContributorTemplateContractsIn(text: string): string {
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), text);
}
