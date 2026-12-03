/** Authenticate the exact callable-props successor before older frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asNumber, asRecord, asString, parseJson } from "../../json-value.ts";
import {
  beforeVNodeFunctionPropsContext,
  beforeVNodeFunctionPropsContextIn,
} from "./vnode-function-props-context-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-function-props/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "303c1cf28eca7d551adcf888db8d30734924d1ef4bca3272de9e0bad191aa952",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeFunctionPropsSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });

function identityFrom(value: unknown): Identity {
  const row = asRecord(value);
  const bytes = asNumber(row.bytes);
  assert.ok(Number.isSafeInteger(bytes) && bytes >= 0, "whole byte length");
  const sha256 = asString(row.sha256);
  assert.match(sha256, /^[0-9a-f]{64}$/u);
  return { bytes, sha256 };
}

function entries(value: unknown, paths: readonly string[]): Entry[] {
  const result = asArray(value).map((value) => {
    const row = asRecord(value);
    const hunks = asArray(row.hunks).map((value) => {
      const hunk = asRecord(value);
      const before = asString(hunk.before),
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
    "closed successor inventory",
  );
  return result;
}

const files = entries(record.files, [
  "crates/vize_canon/src/virtual_ts/helpers/declarations/component-checks.d.ts.txt",
  "crates/vize_canon/src/virtual_ts/helpers/shared_types.rs",
  "npm/cli/virtual-ts.d.ts",
  "npm/cli/virtual-ts.d.mts",
  "npm/cli/virtual-ts.d.cts",
  "npm/cli/scripts/generate-content-mapper-types.ts",
]);
const compiledPreambles = entries(record.compiledPreambles, [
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
    assert.equal(current.split(hunk.after).length, 2, "one exact successor hunk");
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before, "complete frozen predecessor");
  return current;
}

export function beforeVNodeFunctionProps(path: string, current: string): string {
  current = beforeVNodeFunctionPropsContext(path, current);
  const entry = files.find((row) => row.path === path);
  return entry ? restore(current, entry) : current;
}

/** Only exact recorded complete preambles enter the historical comparison. */
export function beforeVNodeFunctionPropsIn(current: string): string {
  current = beforeVNodeFunctionPropsContextIn(current);
  return compiledPreambles.reduce((value, entry) => restore(value, entry), current);
}
