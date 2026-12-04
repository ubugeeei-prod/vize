/** Exact SDK-only layout inverse before callback-context and original custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asNumber, asRecord, asString, parseJson } from "../../json-value.ts";
import { beforeVNodeResolverDiagnosticPosition } from "./vnode-resolver-diagnostic-position-transition.ts";

type Identity = { bytes: number; sha256: string };
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-function-props-leaf/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "fb6ff83d85292f65dd6fa66aea2e769bae2f34da9de3b0763d2c39b7432db664",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeFunctionPropsLeafSource.v1");
assert.equal(record.predecessorSourceRevision, "833de3767a49f0746191674ad8353b04133748b1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
function identityFrom(value: unknown): Identity {
  const row = asRecord(value),
    bytes = asNumber(row.bytes),
    sha256 = asString(row.sha256);
  assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
  assert.match(sha256, /^[0-9a-f]{64}$/u);
  return { bytes, sha256 };
}
const files = asArray(record.files).map((value) => {
  const row = asRecord(value);
  return {
    path: asString(row.path),
    before: identityFrom(row.before),
    after: identityFrom(row.after),
    hunks: asArray(row.hunks).map((value) => {
      const hunk = asRecord(value),
        before = asString(hunk.before),
        after = asString(hunk.after);
      assert.ok(before.length > 0 && after.length > 0 && before !== after);
      return { before, after };
    }),
  };
});
assert.deepEqual(
  files.map((row) => row.path),
  [
    "npm/cli/virtual-ts.d.ts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.cts",
    "npm/cli/package.json",
    "npm/cli/scripts/generate-content-mapper-types.ts",
    "crates/vize/src/commands/content_mapper/helper-abi.json",
    "tools/support/compat/content-mapper/vnode-explicit-owner-transition.ts",
    "tools/support/compat/content-mapper/native-content-mapper-launch-transition.ts",
  ],
);
const additions = asArray(record.additions).map((value) => {
  const row = asRecord(value);
  assert.equal(row.before, null);
  return { path: asString(row.path), after: identityFrom(row.after) };
});
assert.deepEqual(
  additions.map((row) => row.path),
  ["npm/cli/virtual-ts-props.d.ts", "npm/cli/scripts/vnode-function-props-leaf.ts"],
);
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

/** An empty result for a recorded addition denotes no predecessor file. */
export function beforeVNodeFunctionPropsLeaf(path: string, current: string): string {
  current = beforeVNodeResolverDiagnosticPosition(path, current);
  const entry = files.find((row) => row.path === path);
  const addition = additions.find((row) => row.path === path);
  const expected = entry?.after ?? addition?.after;
  if (!expected || identity(current).sha256 !== expected.sha256) return current;
  assert.deepEqual(identity(current), expected);
  // Public forwarders are identical across different semantic leaf bodies.
  // Bind this inverse to the complete current workspace leaf before peeling
  // any recognized source; a stale private module is not this successor.
  const leaf = additions.find((row) => row.path === "npm/cli/virtual-ts-props.d.ts");
  assert.ok(leaf);
  const actualLeaf = readFileSync(
    new URL("../../../../npm/cli/virtual-ts-props.d.ts", import.meta.url),
  );
  assert.deepEqual(
    { bytes: actualLeaf.length, sha256: createHash("sha256").update(actualLeaf).digest("hex") },
    leaf.after,
    "complete current private callable-props leaf",
  );
  if (!entry) return "";
  for (const hunk of entry.hunks) {
    assert.equal(current.split(hunk.after).length, 2, "one exact SDK layout hunk");
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before, "whole inline SDK predecessor");
  return current;
}
