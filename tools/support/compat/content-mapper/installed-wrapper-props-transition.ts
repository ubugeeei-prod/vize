import { beforeNormalScriptEmits } from "./normal-script-emits-transition.ts";
/** Authenticate the installed wrapper-props correction before frozen custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeExtraFallthroughKeys } from "./extra-fallthrough-keys-transition.ts";
import { beforeNativeContentMapperLaunch } from "./native-content-mapper-launch-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
};
const raw = readFileSync(
  new URL(
    "../../../../tests/_fixtures/tooling/installed-wrapper-props-14187.json",
    import.meta.url,
  ),
);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "44b89fdefcbd4406a4a55e08b64766d5e99cffd25f97a7bb972d2d250b9ad58b",
);
const record = JSON.parse(raw.toString("utf8")) as {
  schema: string;
  issue: number;
  credit: unknown;
  files: Entry[];
};
assert.equal(record.schema, "vize.installedWrapperPropsSource.v1");
assert.equal(record.issue, 14187);
assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

export function beforeInstalledWrapperProps(path: string, current: string): string {
  current = beforeNormalScriptEmits(path, current);
  current = beforeNativeContentMapperLaunch(path, current);
  current = beforeExtraFallthroughKeys(path, current);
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
