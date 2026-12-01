/** Authenticate the native content-mapper launch manifest before older custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeContentMapperExecutables } from "./content-mapper-executables-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/native-content-mapper-launch-manifest.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "7e065fe82e27b2ba786d048e3053cf18d369d63749edb6712b46dd770e489a95",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  credit: unknown;
  files: Entry[];
};
assert.equal(record.schema, "vize.nativeContentMapperLaunchSource.v1");
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

export function beforeNativeContentMapperLaunch(path: string, current: string): string {
  current = beforeContentMapperExecutables(path, current);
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
