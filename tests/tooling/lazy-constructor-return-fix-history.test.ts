/** Frozen full packs and exact ordered diagnostic display successors. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { readBeforeComponentDisplayNamesBytes } from "../../tools/support/compat/content-mapper/component-display-names-transition.ts";
import { recordedSource } from "../../tools/support/compat/content-mapper/reviewed-source.ts";
const root = new URL("../../", import.meta.url);
const read = (path: string) => fs.readFileSync(recordedSource(path));
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const raw = read("tests/_fixtures/tooling/lazy-constructor-return-fix-history/record.json");
assert.equal(sha(raw), "d95b2ffd8753088e4de4613c4f4314c91af58c506f0ef9e6df2834941b7974f3");
const record = JSON.parse(raw.toString());
test("all seven full diagnostic histories retain authored bytes and exact code, position and order", () => {
  assert.equal(record.schema, "vize.lazyConstructorReturnFixHistory.v1");
  assert.equal(record.sourceIssue, 14325);
  assert.equal(record.qualificationCredit, false);
  assert.equal(record.cases.length, 7);
  assert.equal(
    sha(
      readBeforeComponentDisplayNamesBytes(
        "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs",
        root,
      ),
    ),
    record.sourceProducerSha256,
  );
  let diagnostics = 0,
    changes = 0;
  for (const row of record.cases) {
    for (const frozen of [row.frozenPack, ...row.inputs]) {
      const bytes = read(frozen.path);
      assert.equal(bytes.length, frozen.bytes);
      assert.equal(sha(bytes), frozen.sha256);
      assert.deepEqual(bytes, Buffer.from(frozen.body));
    }
    const before = structuredClone(row.previousDiagnostics);
    diagnostics += before.length;
    for (const change of row.changes) {
      assert.equal(before[change.index].message, change.before);
      before[change.index].message = change.after;
      changes++;
    }
    assert.deepEqual(before, row.currentDiagnostics);
  }
  assert.equal(diagnostics, 15);
  assert.equal(changes, 7);
});
