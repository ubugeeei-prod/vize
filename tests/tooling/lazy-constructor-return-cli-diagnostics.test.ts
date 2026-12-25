/** Finite CLI display changes retain the entire old source and constructor packet. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { readBeforeComponentDisplayNamesBytes } from "../../tools/support/compat/content-mapper/component-display-names-transition.ts";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";
const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(recordedSource(path));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const raw = read("tests/_fixtures/tooling/lazy-constructor-return-cli-diagnostics/record.json");
assert.equal(sha(raw), "3b440dbf21b250f0bfe0cbaf1da96b1c0ad1711d3c9b9e3c4fa5b4caced28738");
const record = JSON.parse(raw.toString());
test("all CLI display successors retain complete frozen sources and ordered constructor errors", () => {
  assert.equal(record.schema, "vize.lazyConstructorReturnCliDiagnostics.v1");
  assert.equal(record.sourceIssue, 14325);
  assert.equal(record.qualificationCredit, false);
  assert.equal(record.sources.length, 3);
  assert.equal(
    sha(
      readBeforeComponentDisplayNamesBytes(
        "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs",
        root,
      ),
    ),
    record.sourceProducerSha256,
  );
  let changes = 0;
  for (const row of record.sources) {
    const before = Buffer.from(row.beforeBody),
      after = readBeforeComponentDisplayNamesBytes(row.path, root);
    assert.equal(before.length, row.before.bytes);
    assert.equal(sha(before), row.before.sha256);
    assert.equal(after.length, row.after.bytes);
    assert.equal(sha(after), row.after.sha256);
    let restored = after.toString();
    for (const hunk of row.hunks.toReversed()) {
      assert.equal(restored.split(hunk.after).length, 2);
      restored = restored.replace(hunk.after, () => hunk.before);
      changes++;
    }
    assert.equal(restored, before.toString());
  }
  assert.equal(changes, 6);
  const packet = record.constructorPacket;
  const previous = read(packet.previousPath),
    current = read(packet.currentPath);
  assert.equal(previous.length, packet.previous.bytes);
  assert.equal(sha(previous), packet.previous.sha256);
  assert.equal(current.length, packet.current.bytes);
  assert.equal(sha(current), packet.current.sha256);
  const reconstructed = JSON.parse(previous.toString());
  assert.equal(packet.changes.length, 2);
  for (const change of packet.changes) {
    const diagnostics = reconstructed[change.case].files.at(-1).diagnostics;
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[change.index], change.before);
    assert.match(change.before, /^error:5:7 \[TS2322\]/u);
    assert.equal(
      change.after,
      change.before.replace(
        "Type '$ComponentInstance | null'",
        "Type 'NoInfer<$ComponentInstance> | null'",
      ),
    );
    diagnostics[change.index] = change.after;
  }
  assert.deepEqual(JSON.parse(current.toString()), reconstructed);
});
