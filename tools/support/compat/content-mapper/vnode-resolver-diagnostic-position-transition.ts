/** One independently observed authored diagnostic coordinate, before old custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asArray, asRecord, asString, parseJson } from "../../json-value.ts";

const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/vnode-resolver-diagnostic-position/source-transition.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "21ab249ce928d113d0c8302460442f51255e4dfb8698f0bebbe0570713a1ad51",
);
const record = asRecord(parseJson(raw.toString("utf8")));
assert.equal(record.schema, "vize.vnodeResolverDiagnosticPositionSource.v1");
assert.equal(record.predecessorSourceRevision, "e53b28006c54abd5698275ab8a0e2dd94a1e0a0a");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const files = asArray(record.files).map((row) => asRecord(row));
assert.equal(files.length, 1);
const row = files[0]!;
assert.equal(
  row.path,
  "crates/vize_canon/src/batch/type_checker/tests/recent_issues/library_generic_props_fallback/vnode_functions/metadata_owners.rs",
);
const before = asRecord(row.before),
  after = asRecord(row.after),
  hunks = asArray(row.hunks).map((row) => asRecord(row));
assert.equal(hunks.length, 1);
const hunk = hunks[0]!;
assert.equal(asString(hunk.before).replace("5:26:", "5:19:"), hunk.after);
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

export function beforeVNodeResolverDiagnosticPosition(path: string, current: string): string {
  if (path !== row.path || identity(current).sha256 !== after.sha256) return current;
  assert.deepEqual(identity(current), after);
  const expected = asString(hunk.after);
  assert.equal(current.split(expected).length, 2);
  const previous = current.replace(expected, () => asString(hunk.before));
  assert.deepEqual(identity(previous), before);
  return previous;
}
