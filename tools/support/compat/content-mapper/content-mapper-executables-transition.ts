/** Authenticate the content-mapper executable metadata before older custody. */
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
    "../../../../tests/_fixtures/tooling/content-mapper-executable-manifest.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "efb7468c8de256283b5713824cc07fe8f3f163773c26d9f9387d7bfd3a3fd28c",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: unknown;
  files: Entry[];
};
assert.equal(record.schema, "vize.contentMapperExecutableSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

export function beforeContentMapperExecutables(path: string, current: string): string {
  const entry = record.files.find((entry) => entry.path === path);
  if (!entry || identity(current).sha256 !== entry.after.sha256) return current;
  assert.deepEqual(identity(current), entry.after);
  for (const hunk of entry.hunks) {
    assert.notEqual(hunk.after, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(identity(current), entry.before);
  return current;
}
