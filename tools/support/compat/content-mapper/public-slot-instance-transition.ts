/** Authenticate only the exact public-slot instance producer edit before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/public-slot-instance-source-14922.json",
    import.meta.url,
  ),
);
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(sha(raw), "19fb0f913fbdd9890afcd4f374eee014e6baef41427c95f2d9d92bbce2ae9547");
type Identity = { bytes: number; sha256: string };
const record = JSON.parse(raw.toString()) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
assert.equal(record.schema, "vize.publicSlotInstanceSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });

export function beforePublicSlotInstance(path: string, current: string): string {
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
