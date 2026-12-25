/**
 * Authenticate the component display-name edit before older source custody.
 *
 * The generator names a component's instance and checked component type after
 * its file. Readers that authenticate an older record of these producers peel
 * this edit first and see the exact predecessor bytes.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { recordedSource, reviewedSource } from "./reviewed-source.ts";
import { beforePublicSlotInstance } from "./public-slot-instance-transition.ts";
import { beforeKeyedSlotResolver } from "./keyed-slot-resolver-transition.ts";

const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/component-display-names-source.json",
    import.meta.url,
  ),
);
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(sha(raw), "bd2571e4ddbc724a6cefed803281eec9a5967d10ee4fa5ca95454abb228d9229");
type Identity = { bytes: number; sha256: string };
export const componentDisplayNamesRecord = JSON.parse(raw.toString()) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: {
    path: string;
    before: Identity;
    after: Identity;
    hunks: { before: string; after: string }[];
  }[];
};
assert.equal(componentDisplayNamesRecord.schema, "vize.componentDisplayNamesSource.v1");
assert.deepEqual(componentDisplayNamesRecord.credit, {
  compiled: false,
  native: false,
  performance: false,
});

/** The predecessor of a recorded producer's current bytes; anything else is returned as is. */
export function beforeComponentDisplayNames(path: string, current: string): string {
  current = beforeKeyedSlotResolver(path, beforePublicSlotInstance(path, current));
  const entry = componentDisplayNamesRecord.files.find((row) => row.path === path);
  if (!entry || sha(current) !== entry.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), entry.after.bytes);
  for (const hunk of entry.hunks) {
    assert.notEqual(hunk.after, "");
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.equal(Buffer.byteLength(current), entry.before.bytes);
  assert.equal(sha(current), entry.before.sha256);
  return current;
}

/** Read a producer under `root` as the records before this edit pinned it. */
export function readBeforeComponentDisplayNames(path: string, root: URL): string {
  return beforeComponentDisplayNames(path, readFileSync(recordedSource(path, root), "utf8"));
}

/**
 * The bytes the older records pinned for `path` under `root`: a recorded
 * producer peeled from its current file, any other source from its frozen
 * copy once it has moved on.
 */
export function readBeforeComponentDisplayNamesBytes(path: string, root: URL): Buffer {
  if (componentDisplayNamesRecord.files.some((row) => row.path === path))
    return Buffer.from(readBeforeComponentDisplayNames(path, root));
  return readFileSync(reviewedSource(path, root));
}
