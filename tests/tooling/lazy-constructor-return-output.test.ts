/** Authenticate complete source, snapshot, packet and diagnostic successors. */
import assert from "node:assert/strict";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import {
  beforeLazyConstructorReturn,
  beforeLazyConstructorSnapshot,
} from "../_helpers/lazy-constructor-return-output-transition.ts";
import {
  readLazyConstructorSuccessor,
  restoreRecordedLazyConstructorOutput,
} from "./support/lazy-constructor-return-snapshot.ts";
import { readBeforeComponentDisplayNamesBytes } from "../../tools/support/compat/content-mapper/component-display-names-transition.ts";
import { beforeComponentDisplayNames } from "../_helpers/component-display-names-transition.ts";
import { readContentMapperBaselinePredecessor } from "./support/content-mapper-lazy-return-baselines.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(recordedSource(path));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const directory = "tests/_fixtures/tooling/lazy-constructor-return-output/";
const manifest = JSON.parse(read(directory + "manifest.json").toString());
const body = (source: string) => source.split("---\n").slice(2).join("---\n");

test("every complete native output preserves its exact immediate predecessor", () => {
  assert.equal(manifest.schema, "vize.lazyConstructorReturnOutput.v1");
  assert.equal(
    sha(readBeforeComponentDisplayNamesBytes(manifest.source.path, root)),
    manifest.source.sha256,
  );
  const archive = read(directory + manifest.predecessors.file);
  assert.equal(archive.length, manifest.predecessors.bytes);
  assert.equal(sha(archive), manifest.predecessors.sha256);
  const predecessors = JSON.parse(gunzipSync(archive).toString()) as Record<string, string>;
  assert.equal(Object.keys(predecessors).length, manifest.files.length);
  assert.deepEqual(
    Object.keys(predecessors).sort(),
    manifest.files.map((file: { path: string }) => file.path).sort(),
  );
  let diagnostics = 0;
  let displays = 0;
  for (const file of manifest.files) {
    const current = readLazyConstructorSuccessor(file.path);
    const previous = Buffer.from(predecessors[file.path]!);
    assert.equal(current.length, file.after.bytes, file.path);
    assert.equal(sha(current), file.after.sha256, file.path);
    assert.equal(previous.length, file.before.bytes, file.path);
    assert.equal(sha(previous), file.before.sha256, file.path);
    assert.deepEqual(restoreRecordedLazyConstructorOutput(file.path, current), previous);
    if (file.kind === "snapshot") {
      assert.equal(
        beforeLazyConstructorSnapshot(body(current.toString())),
        body(previous.toString()),
        file.path,
      );
    } else if (file.kind === "raw") {
      assert.equal(beforeLazyConstructorReturn(current.toString()), previous.toString(), file.path);
      if (file.beforePath) assert.deepEqual(read(file.beforePath), previous);
    } else if (file.kind === "diagnostic-source") {
      diagnostics += file.diagnosticCount;
      assert.equal(file.previousDiagnostics.length, file.diagnosticCount);
      assert.equal(file.currentDiagnostics.length, file.diagnosticCount);
      for (let index = 0; index < file.diagnosticCount; index++) {
        const before = file.previousDiagnostics[index];
        const after = file.currentDiagnostics[index];
        assert.deepEqual(after.slice(0, 2), before.slice(0, 2));
        assert.deepEqual(after.slice(3), before.slice(3));
        assert.equal(after[2].match(/^\d+:\d+/u)?.[0], before[2].match(/^\d+:\d+/u)?.[0]);
      }
      let restored = current.toString();
      for (const hunk of file.hunks.toReversed()) {
        assert.equal(restored.split(hunk.after).length, 2);
        restored = restored.replace(hunk.after, () => hunk.before);
        displays++;
      }
      assert.equal(restored, previous.toString());
    } else assert.equal(file.kind, "projection-record");
  }
  assert.equal(diagnostics, 24);
  assert.equal(displays, 12);
});

test("a missing or extra wrapper cannot claim a recorded complete output", () => {
  const file = manifest.files.find((file: { path: string }) =>
    file.path.endsWith("loose-targets-lazy-return.ts.txt"),
  );
  assert.ok(file);
  const current = read(file.path);
  const missing = Buffer.from(
    beforeLazyConstructorReturn(beforeComponentDisplayNames(current.toString())),
  );
  assert.notDeepEqual(missing, current);
  assert.throws(() => restoreRecordedLazyConstructorOutput(file.path, missing));
  assert.throws(() =>
    restoreRecordedLazyConstructorOutput(file.path, Buffer.concat([current, current])),
  );
  assert.throws(() =>
    restoreRecordedLazyConstructorOutput(file.path, Buffer.concat([current, Buffer.from("\n")])),
  );
});

test("the recursive-read span retains the complete predecessor and independent plain-host control", () => {
  const directory = "tests/_fixtures/tooling/lazy-constructor-return-diagnostic-span/";
  const record = JSON.parse(read(directory + "record.json").toString());
  assert.equal(record.schema, "vize.lazyConstructorReturnDiagnosticSpan.v1");
  for (const [identity, bytes] of [
    [record.before, read(directory + "predecessor.rs.txt")],
    [record.after, readContentMapperBaselinePredecessor(record.source)],
    [record.reference, read(directory + record.reference.path)],
  ] as const) {
    assert.equal(bytes.length, identity.bytes);
    assert.equal(sha(bytes), identity.sha256);
  }
  assert.deepEqual(record.before.recursiveRead, { code: 5114, line: 6, column: 10 });
  assert.deepEqual(record.after.recursiveRead, { code: 5114, line: 6, column: 1 });
  assert.deepEqual(record.reference.diagnostic, record.after.recursiveRead);
  assert.equal(record.reference.contentMapper, false);
  assert.deepEqual(record.reference.hosts, ["typescript@7.1.0-beta", "tsrs@7.1.0-beta.tsrs8"]);
  const reference = read(directory + record.reference.path).toString();
  assert.equal(reference.split("\n")[5], "instance.editorTheme");
});
