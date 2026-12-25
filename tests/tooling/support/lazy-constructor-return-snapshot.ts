/** Read the complete immediate predecessor of a qualified lazy-return successor. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeLazyPublicReturn } from "../../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";
import { readBeforeComponentDisplayNamesBytes } from "../../../tools/support/compat/content-mapper/component-display-names-transition.ts";
import {
  recordedSource,
  reviewedSource,
} from "../../../tools/support/compat/content-mapper/reviewed-source.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(recordedSource(path));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const directory = "tests/_fixtures/tooling/lazy-constructor-return-output/";
const manifest = JSON.parse(read(directory + "manifest.json").toString("utf8"));
const archive = read(directory + manifest.predecessors.file);
assert.equal(archive.length, manifest.predecessors.bytes);
assert.equal(sha(archive), manifest.predecessors.sha256);
const predecessors = JSON.parse(gunzipSync(archive).toString("utf8")) as Record<string, string>;

/**
 * The recorded successor bytes of a native output. An output that has since
 * moved on is read from its frozen copy. The producer source is read live,
 * before the later component display-name edit: its frozen copy holds the
 * bytes of an older record.
 */
export function readLazyConstructorSuccessor(path: string): Buffer {
  const recorded = manifest.files.some((entry: { path: string }) => entry.path === path);
  if (recorded) return readFileSync(reviewedSource(path, root));
  return readBeforeComponentDisplayNamesBytes(path, root);
}

export function readLazyConstructorPredecessor(path: string): Buffer {
  return restoreRecordedLazyConstructorOutput(path, readLazyConstructorSuccessor(path));
}

export function restoreRecordedLazyConstructorOutput(path: string, current: Buffer): Buffer {
  if (path === manifest.source.path) {
    assert.equal(sha(current), manifest.source.sha256);
    return Buffer.from(beforeLazyPublicReturn(path, current.toString("utf8")));
  }
  const file = manifest.files.find((entry: { path: string }) => entry.path === path);
  if (!file) return current;
  assert.equal(current.length, file.after.bytes, path);
  assert.equal(sha(current), file.after.sha256, path);
  const previous = Buffer.from(predecessors[path]!);
  assert.equal(previous.length, file.before.bytes, path);
  assert.equal(sha(previous), file.before.sha256, path);
  return previous;
}
