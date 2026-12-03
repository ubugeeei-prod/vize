/** Exact explicit-owner classification inverse before resolver-priority custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asNumber, asRecord, asString, parseJson } from "../../json-value.ts";
import { beforeVNodeFunctionPropsLeaf } from "./vnode-function-props-leaf-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-explicit-owner/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "710cd50e7becdf438eaacbda76a0b7ab9b62433d7e99d160522a52d2df8c5d0a",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeExplicitOwnerSource.v1");
assert.equal(record.sourceRevision, "3a55cd4a07ec392734bca26195736e2f4cad170f");
assert.equal(record.predecessorSourceRevision, "3a05d2264c0b59308921adc283a7a22ebeb09d2a");
assert.equal(record.testFirstSourceRevision, "b54f383b5b34d464e60d392666df1c5b660d721a");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
function identityFrom(value: unknown): Identity {
  const row = asRecord(value),
    bytes = asNumber(row.bytes),
    sha256 = asString(row.sha256);
  assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
  assert.match(sha256, /^[0-9a-f]{64}$/u);
  return { bytes, sha256 };
}
function entries(value: unknown, paths: readonly string[]): Entry[] {
  const result = asArray(value).map((value) => {
    const row = asRecord(value);
    const hunks = asArray(row.hunks).map((value) => {
      const hunk = asRecord(value),
        before = asString(hunk.before),
        after = asString(hunk.after);
      assert.ok(before.length > 0 && after.length > 0 && before !== after);
      return { before, after };
    });
    assert.ok(hunks.length > 0);
    return {
      path: asString(row.path),
      before: identityFrom(row.before),
      after: identityFrom(row.after),
      hunks,
    };
  });
  assert.deepEqual(
    result.map((row) => row.path),
    paths,
    "closed explicit owner inventory",
  );
  return result;
}
const files = entries(record.files, [
  "crates/vize_canon/src/batch/type_checker/tests/recent_issues/library_generic_props_fallback/vnode_functions.rs",
  "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
  "npm/cli/virtual-ts.d.ts",
  "npm/cli/virtual-ts.d.mts",
  "npm/cli/virtual-ts.d.cts",
  "npm/cli/scripts/vnode-function-props-exports.ts",
  "crates/vize/src/commands/content_mapper/helper-abi.json",
]);
const additions = asArray(record.additions).map((value) => {
  const row = asRecord(value);
  assert.equal(row.before, null);
  assert.equal(row.beforeImage, undefined);
  return { path: asString(row.path), after: identityFrom(row.after) };
});
assert.deepEqual(
  additions.map((row) => row.path),
  [
    "crates/vize_canon/src/batch/type_checker/tests/recent_issues/library_generic_props_fallback/vnode_functions/metadata_owners.rs",
  ],
);
const preambles = entries(record.compiledPreambles, [
  "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS",
  "vize_canon::virtual_ts::SHARED_PREAMBLE_STRICT_DTS",
]);
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
function restore(current: string, entry: Entry): string {
  if (identity(current).sha256 !== entry.after.sha256) return current;
  assert.deepEqual(identity(current), entry.after);
  for (const hunk of entry.hunks) {
    assert.equal(current.split(hunk.after).length, 2, "one exact explicit owner hunk");
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before, "whole explicit-owner predecessor");
  return current;
}
export function beforeVNodeExplicitOwner(path: string, current: string): string {
  current = beforeVNodeFunctionPropsLeaf(path, current);
  const entry = files.find((row) => row.path === path);
  if (entry) return restore(current, entry);
  const addition = additions.find((row) => row.path === path);
  if (!addition || identity(current).sha256 !== addition.after.sha256) return current;
  assert.deepEqual(identity(current), addition.after);
  // Empty transport denotes absence in the predecessor tree, not an empty file.
  return "";
}
/** Pure source-composed constants; this transport grants no compiled credit. */
export function beforeVNodeExplicitOwnerIn(current: string): string {
  return preambles.reduce((value, entry) => restore(value, entry), current);
}
