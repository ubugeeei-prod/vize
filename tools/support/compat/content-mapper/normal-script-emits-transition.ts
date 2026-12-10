/** Authenticate the editor event-ownership change before frozen source custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeComponentDisplayNames } from "./component-display-names-transition.ts";
const raw = readFileSync(
  new URL("../../../../tests/_fixtures/tooling/normal-script-emits-14651.json", import.meta.url),
);
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
assert.equal(sha(raw), "e0dbae590c760dfb956184fd8203de0aa046223d03e71db388e63f9f5deb3478");
export const normalScriptEmitsRecord = JSON.parse(raw.toString()) as {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: {
    path: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  }[];
};
assert.equal(normalScriptEmitsRecord.schema, "vize.normalScriptEmitsSource.v1");
assert.deepEqual(normalScriptEmitsRecord.credit, {
  compiled: false,
  native: false,
  performance: false,
});
export function beforeNormalScriptEmits(path: string, current: string): string {
  current = beforeComponentDisplayNames(path, current);
  const entry = normalScriptEmitsRecord.files.find((row) => row.path === path);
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
