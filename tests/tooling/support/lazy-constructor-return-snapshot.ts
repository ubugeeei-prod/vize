/** Read the complete immediate predecessor of a qualified lazy-return successor. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeLazyPublicReturn } from "../../../tools/support/compat/content-mapper/component-constructor-export-transition.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const directory = "tests/_fixtures/tooling/lazy-constructor-return-output/";
const manifest = JSON.parse(read(directory + "manifest.json").toString("utf8"));
const archive = read(directory + manifest.predecessors.file);
assert.equal(archive.length, manifest.predecessors.bytes);
assert.equal(sha(archive), manifest.predecessors.sha256);
const predecessors = JSON.parse(gunzipSync(archive).toString("utf8")) as Record<string, string>;

export function readLazyConstructorPredecessor(path: string): Buffer {
  return restoreRecordedLazyConstructorOutput(path, read(path));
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
