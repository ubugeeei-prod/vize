/** Read exact frozen snapshots for transitions that predate public instance props. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { readLazyConstructorPredecessor } from "./lazy-constructor-return-snapshot.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(
  read("tests/_fixtures/tooling/public-instance-props-output/manifest.json").toString("utf8"),
) as {
  predecessors: { path: string; bytes: number; sha256: string };
  additionalPredecessors?: { path: string; bytes: number; sha256: string }[];
  files: {
    path: string;
    frozen: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
  }[];
};
const predecessors: Record<string, string> = {};
for (const entry of [manifest.predecessors, ...(manifest.additionalPredecessors ?? [])]) {
  const archive = read(entry.path);
  assert.equal(archive.length, entry.bytes);
  assert.equal(sha(archive), entry.sha256);
  Object.assign(predecessors, JSON.parse(gunzipSync(archive).toString("utf8")));
}

export function readPublicPropsPredecessor(path: string): Buffer {
  const current = readLazyConstructorPredecessor(path);
  const file = manifest.files.find((file) => file.path === path);
  if (!file) return current;
  assert.equal(current.length, file.after.bytes, path);
  assert.equal(sha(current), file.after.sha256, path);
  const previous = Buffer.from(predecessors[file.frozen]!);
  assert.equal(previous.length, file.before.bytes, path);
  assert.equal(sha(previous), file.before.sha256, path);
  return previous;
}
