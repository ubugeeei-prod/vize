/** Authenticate native snapshot successors and their complete frozen predecessors. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

import { readLazyConstructorPredecessor } from "./support/lazy-constructor-return-snapshot.ts";

const read = (path: string) => readLazyConstructorPredecessor(path);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(
  read("tests/_fixtures/tooling/public-instance-props-output/manifest.json").toString("utf8"),
) as {
  schema: string;
  source: { path: string; sha256: string };
  predecessors: { path: string; bytes: number; sha256: string };
  additionalPredecessors?: { path: string; bytes: number; sha256: string }[];
  files: {
    path: string;
    frozen: string;
    before: { bytes: number; sha256: string };
    after: { bytes: number; sha256: string };
    insertions: number;
    kind?: "listener-packets" | "raw";
  }[];
};

function predecessorBody(source: string, raw = false): { text: string; insertions: number } {
  let insertions = 0;
  const text = source.replace(
    /(?<=[}&,] )Readonly<(?:Props|\$ResolvedProps)(?:<[^<>\n]*>)?> & /gu,
    () => {
      insertions++;
      return "";
    },
  );
  return { text: raw ? text : text.split("---\n").slice(2).join("---\n"), insertions };
}

test("native public prop snapshots preserve every predecessor body and exact successor byte", () => {
  assert.equal(manifest.schema, "vize.publicInstancePropsOutput.v1");
  assert.equal(sha(read(manifest.source.path)), manifest.source.sha256);
  assert.equal(manifest.files.length, 74);
  assert.equal(new Set(manifest.files.map((file) => file.path)).size, 74);
  const predecessors: Record<string, string> = {};
  for (const entry of [manifest.predecessors, ...(manifest.additionalPredecessors ?? [])]) {
    const archive = read(entry.path);
    assert.equal(archive.length, entry.bytes);
    assert.equal(sha(archive), entry.sha256);
    Object.assign(predecessors, JSON.parse(gunzipSync(archive).toString("utf8")));
  }
  assert.equal(Object.keys(predecessors).length, 74);
  for (const file of manifest.files) {
    const before = Buffer.from(predecessors[file.frozen]!);
    const after = read(file.path);
    assert.equal(before.length, file.before.bytes, file.path);
    assert.equal(sha(before), file.before.sha256, file.path);
    assert.equal(after.length, file.after.bytes, file.path);
    assert.equal(sha(after), file.after.sha256, file.path);
    if (file.kind === "listener-packets") {
      assert.deepEqual(restorePackets(after), packetBody(before));
      continue;
    }
    const restored = predecessorBody(after.toString("utf8"), file.kind === "raw");
    assert.equal(restored.insertions, file.insertions, file.path);
    assert.equal(
      restored.text,
      file.kind === "raw"
        ? before.toString("utf8")
        : before.toString("utf8").split("---\n").slice(2).join("---\n"),
      file.path,
    );
  }
});

function packetBody(bytes: Buffer) {
  return JSON.parse(bytes.toString("utf8").split("---\n").slice(2).join("---\n"));
}

function restorePackets(bytes: Buffer) {
  const packets = packetBody(bytes);
  assert.equal(packets.length, 28);
  for (const packet of packets) {
    const transform = packet.transform;
    const text: string = transform.text;
    const ranges = [
      ...text.matchAll(/(?<=[}&,] )Readonly<(?:Props|\$ResolvedProps)(?:<[^<>\n]*>)?> & /gu),
    ].map((match) => [match.index!, match.index! + match[0].length]);
    const point = (offset: number) => {
      assert.ok(ranges.every(([start, end]) => offset <= start! || offset >= end!));
      return (
        offset -
        ranges.reduce((size, [start, end]) => size + (end! <= offset ? end! - start! : 0), 0)
      );
    };
    for (const mapping of transform.mappings) {
      const start = point(mapping[0]);
      const end = point(mapping[0] + mapping[1]);
      mapping[0] = start;
      mapping[1] = end - start;
    }
    for (const directive of transform.diagnosticDirectives.directives) {
      directive[2] = point(directive[2]);
      directive[3] = point(directive[3]);
    }
    transform.text = text.replace(
      /(?<=[}&,] )Readonly<(?:Props|\$ResolvedProps)(?:<[^<>\n]*>)?> & /gu,
      "",
    );
  }
  return packets;
}
