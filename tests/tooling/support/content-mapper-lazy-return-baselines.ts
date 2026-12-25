/** Exact diagnostic successors for the already-landed lazy constructor return. */
import assert from "node:assert/strict";
import { recordedSource } from "../../../tools/support/compat/content-mapper/reviewed-source.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readBeforeComponentDisplayNamesBytes } from "../../../tools/support/compat/content-mapper/component-display-names-transition.ts";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(recordedSource(path));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const directory = "tests/_fixtures/tooling/content-mapper-lazy-return-baselines/";
const recordSha256 = "27647958b50ef960cc990973feb09591dad4f3f3b8eafc92fc17b8656991c361";

export function authenticateContentMapperBaselineRecord(bytes: Buffer) {
  assert.equal(sha(bytes), recordSha256);
  const value = JSON.parse(bytes.toString("utf8"));
  assert.equal(value.schema, "vize.contentMapperLazyReturnBaselines.v1");
  assert.equal(value.sourceIssue, 14325);
  return value;
}

const record = authenticateContentMapperBaselineRecord(read(directory + "record.json"));

function checked(identity: { path: string; bytes: number; sha256: string }): Buffer {
  const bytes = readBeforeComponentDisplayNamesBytes(identity.path, root);
  assert.equal(bytes.length, identity.bytes, identity.path);
  assert.equal(sha(bytes), identity.sha256, identity.path);
  return bytes;
}

export function restoreContentMapperBaselineSource(path: string, current: Buffer): Buffer {
  checked(record.producer);
  const source = record.sources.find((source: { path: string }) => source.path === path);
  assert.ok(source, "only a recorded complete source can restore its predecessor");
  assert.equal(current.length, source.current.bytes, path);
  assert.equal(sha(current), source.current.sha256, path);
  const previous = checked(source.previous);
  let restored = current.toString("utf8");
  for (const hunk of source.hunks.toReversed()) {
    assert.notEqual(hunk.after, "");
    assert.equal(restored.split(hunk.after).length, 2, path);
    restored = restored.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(Buffer.from(restored), previous);
  return previous;
}

export function readContentMapperBaselinePredecessor(path: string): Buffer {
  return restoreContentMapperBaselineSource(path, readBeforeComponentDisplayNamesBytes(path, root));
}

export function assertContentMapperDiagnosticSuccessor(previous: unknown, current: unknown): void {
  checked(record.producer);
  assert.deepEqual(previous, JSON.parse(checked(record.genericResults.previous).toString("utf8")));
  assert(Array.isArray(previous));
  assert.equal(previous.length, record.genericResults.count);
  assert.equal(record.genericResults.count, 18);
  const expected = structuredClone(previous);
  assert.deepEqual(
    record.genericResults.changes.map((change: { index: number }) => change.index),
    [14, 17],
  );
  for (const change of record.genericResults.changes) {
    const packet = expected[change.index];
    assert.deepEqual(packet.identity, {
      issue: 11368,
      variant: "non-generic-control",
      phase: change.index === 14 ? "wrong" : "restore",
      bad: true,
      line: 5,
      column: 14,
      expectedCode: 2339,
      expectedProperty: "nope",
    });
    assert.equal(packet.status, 2);
    assert.equal(packet.success, false);
    assert.equal(packet.stdout, change.before);
    assert.deepEqual(packet.stdoutBytes, [...Buffer.from(change.before)]);
    assert.equal(
      change.after,
      change.before.replace("type '$ComponentInstance'", "type 'NoInfer<$ComponentInstance>'"),
    );
    packet.stdout = change.after;
    packet.stdoutBytes = [...Buffer.from(change.after)];
  }
  assert.deepEqual(JSON.parse(checked(record.genericResults.current).toString("utf8")), expected);
  assert.deepEqual(current, expected);
}
