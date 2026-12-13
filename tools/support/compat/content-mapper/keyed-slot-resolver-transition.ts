/** Authenticate only the exact keyed-slot producer edit before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/keyed-slot-resolver-source-14770.json",
    import.meta.url,
  ),
);
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(sha(raw), "ccf50cf8eca392921e3781d86f89cab16bdca0bd47210e86437fac8041102e2b");
type Identity = { bytes: number; sha256: string };
const record = JSON.parse(raw.toString()) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
assert.equal(record.schema, "vize.keyedSlotResolverSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });

export function beforeKeyedSlotResolver(path: string, current: string): string {
  if (path !== record.path || sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  for (const hunk of record.hunks) {
    assert.notEqual(hunk.after, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}
