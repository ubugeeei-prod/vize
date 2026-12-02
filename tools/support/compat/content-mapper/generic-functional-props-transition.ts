/** Undo only the authenticated #14306 helper images before frozen custody. */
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
    "../../../../tests/_fixtures/tooling/generic-functional-props-14306.json",
    import.meta.url,
  ),
);
const digest = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
assert.equal(digest(raw), "6153acea541d7f1ebf1372754a2a88edcf073570151e880596b6c3a65b1645a3");
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  source: { before: string; after: string };
  files: Entry[];
  compiledPreambles: Entry[];
};
assert.equal(record.schema, "vize.genericFunctionalPropsSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
assert.deepEqual(record.source, {
  before: "c773ec34518e1eb325a48efa28cb49c8394ec1e9",
  after: "c081d2f18a8e33e23d01b634dc6f65c6db6a7f1c",
});
assert.deepEqual(
  record.files.map((row) => row.path),
  [
    "crates/vize/src/commands/content_mapper/helper-abi.json",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
    "npm/cli/scripts/component-raw-prop-exports.ts",
    "npm/cli/virtual-ts.d.cts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.ts",
  ],
);
assert.deepEqual(
  record.compiledPreambles.map((row) => row.path),
  [
    "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS",
    "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS",
  ],
);
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: digest(text),
});

function restore(current: string, entry: Entry): string {
  // Unknown and older images remain untouched for their owning historical
  // layer. A matching entire image is the only input this inverse may edit.
  if (digest(current) !== entry.after.sha256) return current;
  assert.deepEqual(identity(current), entry.after);
  for (const hunk of entry.hunks) {
    assert.notEqual(hunk.after, "");
    assert.notEqual(hunk.before, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before);
  return current;
}

export function beforeGenericFunctionalProps(file: string, current: string): string {
  const entry = record.files.find((row) => row.path === file);
  return entry ? restore(current, entry) : current;
}

export function beforeGenericFunctionalPropsIn(current: string): string {
  return record.compiledPreambles.reduce((text, entry) => restore(text, entry), current);
}
