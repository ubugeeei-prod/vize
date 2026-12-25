/** Authenticate the complete named-component producer before older source custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeComponentDisplayNames } from "./component-display-names-transition.ts";
import { beforeWrapperProps } from "./wrapper-props-transition.ts";
import { recordedSource } from "./reviewed-source.ts";

export const namedComponentSource =
  "crates/vize_canon/src/virtual_ts/generator/component_export.rs";
const recordPath = "tests/_fixtures/tooling/named-component-source.json";
const recordSha = "f631af1631b9fa17c8e55332f73c63dd39dc6e5d3af0fdbdd0b1092a5ad64048";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const read = (path: string) => readFileSync(recordedSource(path), "utf8");

export function beforeNamedComponent(path: string, current: string): string {
  if (path !== namedComponentSource) return current;
  current = beforeWrapperProps(path, current);
  const raw = read(recordPath);
  assert.equal(sha(raw), recordSha, "immutable named-component source transition");
  const record = JSON.parse(raw) as {
    schema: string;
    credit: { compiled: boolean; native: boolean; performance: boolean };
    source: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    added: { path: string; bytes: number; sha256: string };
    hunks: { before: string; after: string }[];
  };
  assert.equal(record.schema, "vize.namedComponentSource.v1");
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.source, path);
  if (sha(current) !== record.after.sha256) return current;
  assert.equal(Buffer.byteLength(current), record.after.bytes);
  const added = beforeComponentDisplayNames(record.added.path, read(record.added.path));
  assert.equal(Buffer.byteLength(added), record.added.bytes);
  assert.equal(sha(added), record.added.sha256, "complete named-component helper");
  for (const hunk of record.hunks) {
    assert.equal(current.split(hunk.after).length, 2);
    current = current.replace(hunk.after, () => hunk.before);
  }
  const frozen = read(`tests/_fixtures/byte-custody/${path}`);
  assert.equal(current, frozen);
  assert.equal(Buffer.byteLength(current), record.before.bytes);
  assert.equal(sha(current), record.before.sha256);
  return current;
}
