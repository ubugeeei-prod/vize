/** Exact callback-context/arity inverse before the original callable-props record. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asNumber, asRecord, asString, parseJson } from "../../json-value.ts";
import {
  beforeVNodeExplicitResolver,
  beforeVNodeExplicitResolverIn,
} from "./vnode-explicit-resolver-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-function-props-context/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "a8d4c71de0b7cb0558e6d91c227b1afa5847fe3b32ac65cb25552b1fa8375046",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeFunctionPropsContextSource.v1");
assert.equal(record.sourceRevision, "7fb0c2b7ef1b17e04e5afc2e0ee9f4ccef3a9ab8");
assert.equal(record.predecessorSourceRevision, "6ff43f08eaf31d63273e5160ba70c12e64d1e7af");
assert.deepEqual(record.sourceRecord, {
  path: "tests/_fixtures/tooling/vnode-function-props/source-transition.json",
  sha256: "303c1cf28eca7d551adcf888db8d30734924d1ef4bca3272de9e0bad191aa952",
});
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
    "closed context successor inventory",
  );
  return result;
}

const files = entries(record.files, [
  "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  "crates/vize_canon/src/virtual_ts/helpers/shared_types.rs",
  "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
  "crates/vize_canon/src/virtual_ts/expressions/callback_prop_resolution.rs",
  "crates/vize_canon/src/virtual_ts/expressions/callback_prop_resolution_tests.rs",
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
    assert.equal(current.split(hunk.after).length, 2, "one exact context successor hunk");
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before, "complete callable-props predecessor");
  return current;
}

export function beforeVNodeFunctionPropsContext(path: string, current: string): string {
  current = beforeVNodeExplicitResolver(path, current);
  const entry = files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}

/** Pure complete source-composed images; actual compiled/native verification is separate. */
export function beforeVNodeFunctionPropsContextIn(current: string): string {
  current = beforeVNodeExplicitResolverIn(current);
  return preambles.reduce((value, entry) => restore(value, entry), current);
}
