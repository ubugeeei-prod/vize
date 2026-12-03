/** Exact explicit-resolver ownership inverse before callback-context custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asNumber, asRecord, asString, parseJson } from "../../json-value.ts";
import {
  beforeVNodeExplicitOwner,
  beforeVNodeExplicitOwnerIn,
} from "./vnode-explicit-owner-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-explicit-resolver/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "f291a8b815dfa68d29b05d59c2d371939bfa29ad2c1a5ba9c931313874365f6d",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeExplicitResolverSource.v1");
assert.equal(record.sourceRevision, "d7559384eaebd44cfc8f9a645fe24d68c5d81e5f");
assert.equal(record.predecessorSourceRevision, "68514e7f76ae081326bda8dbd9bb8c469236a8a9");
assert.equal(record.testFirstSourceRevision, "4c2a3a21a19617998022b7e2cb3e21fdb8c6226a");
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
    "closed explicit resolver inventory",
  );
  return result;
}
const files = entries(record.files, [
  "crates/vize_canon/src/batch/type_checker/tests/recent_issues/library_generic_props_fallback/vnode_functions.rs",
  "crates/vize_canon/src/batch/type_checker/tests/recent_issues/library_generic_props_fallback/vnode_functions/contexts.rs",
  "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
  "npm/cli/virtual-ts.d.ts",
  "npm/cli/virtual-ts.d.mts",
  "npm/cli/virtual-ts.d.cts",
  "npm/cli/scripts/vnode-function-props-exports.ts",
  "crates/vize/src/commands/content_mapper/helper-abi.json",
]);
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
    assert.equal(current.split(hunk.after).length, 2, "one exact explicit resolver hunk");
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before, "whole callback-context predecessor");
  return current;
}
export function beforeVNodeExplicitResolver(path: string, current: string): string {
  current = beforeVNodeExplicitOwner(path, current);
  const entry = files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}
/** Pure source-composed constants; this transport grants no compiled credit. */
export function beforeVNodeExplicitResolverIn(current: string): string {
  current = beforeVNodeExplicitOwnerIn(current);
  return preambles.reduce((value, entry) => restore(value, entry), current);
}
