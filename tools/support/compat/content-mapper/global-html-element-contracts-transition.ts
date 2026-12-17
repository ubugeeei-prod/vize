/** Rewind only the exact global HTMLElement helper successor before frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  beforeFallthroughSpreadValues,
  beforeFallthroughSpreadValuesIn,
} from "./fallthrough-spread-values-transition.ts";
type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/global-html-element-contracts-14794.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "c1ddb7f99e03f32fd8739346818f027c66c8c9dd2fcecec44e20119d480f97a3",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.globalHtmlElementContractsSource.v1");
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
export function beforeGlobalHtmlElementContracts(path: string, text: string): string {
  text = beforeFallthroughSpreadValues(path, text);
  const entry = record.files.find((entry) => entry.path === path);
  return entry ? restore(text, entry) : text;
}
export function beforeGlobalHtmlElementContractsIn(text: string): string {
  text = beforeFallthroughSpreadValuesIn(text);
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), text);
}
