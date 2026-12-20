import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { deserialize } from "node:v8";

import { readDisplayNameSnapshotSuccessor } from "../_helpers/check-snapshot-display-names.ts";
import { readPublicSlotSnapshotSuccessor } from "../_helpers/check-snapshot-public-slots.ts";
import {
  loadSnapshotBook,
  readSnapshotBook,
  readSnapshotSuccessor,
  validateSnapshotBook,
  assertSlotNameTransition,
  type SnapshotBook,
} from "../_helpers/check-snapshot-successors.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string): Buffer => fs.readFileSync(path.join(root, file));
const book = readSnapshotBook(root);

test("four complete snapshot successors retain all historical fields and exact deltas", () => {
  assert.deepEqual(
    book.rows.map(({ id, files, delta }) => [id, files.length, delta.length]),
    [
      ["compiler-macros", 13, 13],
      ["style-preprocessors", 5, 5],
      ["typecheck-errors", 18, 18],
      ["vue2-elm-js-mixin", 61, 6],
    ],
  );
  const typecheck = book.rows[2];
  assert.equal(typecheck.counts.previous.errorCount, 26);
  assert.equal(typecheck.counts.current.errorCount, 26);
  const vue2 = book.rows[3];
  assert.equal(vue2.counts.previous.errorCount, 407);
  assert.equal(vue2.counts.current.errorCount, 392);
  for (const row of book.rows.slice(0, 3)) {
    assert.equal(
      readSnapshotSuccessor(root, row.id, row.previous.receipt).snapshotName,
      row.snapshotName,
    );
  }
  assert.equal(readSnapshotSuccessor(root, vue2.id, null).snapshotName, vue2.snapshotName);
  assert.throws(() => readSnapshotSuccessor(root, "ecosystem-products", null));
  assert.throws(() => readSnapshotSuccessor(root, "typecheck-errors", {}));
});

test("missing, reordered or duplicate whole populations cannot qualify", () => {
  for (const change of [
    (value: SnapshotBook) => value.rows.pop(),
    (value: SnapshotBook) => value.rows.reverse(),
    (value: SnapshotBook) => value.rows.splice(1, 1, value.rows[0]),
  ]) {
    const value = structuredClone(book);
    change(value);
    assert.throws(() => validateSnapshotBook(value, read));
  }
});

test("every predecessor and successor rejects whole-field and opaque-field mutation", () => {
  for (const row of book.rows)
    for (const snapshot of [
      row.previous,
      ...(row.intermediate ? [row.intermediate] : []),
      row.current,
    ]) {
      const original = JSON.parse(read(snapshot.path).toString());
      for (const change of [
        (value: any) => value.files.pop(),
        (value: any) => value.files.reverse(),
        (value: any) => value.files[0].diagnostics.push("error:1:1 [TS9999] changed"),
        (value: any) => (value.files[0].file += ".changed"),
        (value: any) => (value.files[0].virtualTs = "changed whole generated source"),
        (value: any) => (value.files[0].opaque = { retained: false }),
        (value: any) => value.warningCount++,
        (value: any) => delete value.files[0].diagnostics,
      ]) {
        const altered = structuredClone(original);
        change(altered);
        const bytes = Buffer.from(`${JSON.stringify(altered, null, 2)}\n`);
        assert.throws(
          () => validateSnapshotBook(book, (file) => (file === snapshot.path ? bytes : read(file))),
          snapshot.path,
        );
      }
    }
});

test("post-slot snapshots admit only the exact named-owner insertions", () => {
  for (const transition of book.slotTransition!.rows) {
    const row = book.rows.find(({ id }) => id === transition.id)!;
    const before = JSON.parse(read(row.intermediate!.path).toString());
    const after = JSON.parse(read(row.current.path).toString());
    assertSlotNameTransition(before, after, transition);
    for (const mutate of [
      (value: any) =>
        (value.files.find((file: any) => file.file === transition.file).virtualTs +=
          "\nnew constructor body"),
      (value: any) => value.files[0].diagnostics.push("error:1:1 [TS9999] changed"),
      (value: any) => (value.files[0].mappings = [{ generated: 1, source: 0 }]),
      (value: any) => (value.opaque = { lost: true }),
      (value: any) => value.files.reverse(),
    ]) {
      const value = structuredClone(after);
      mutate(value);
      assert.throws(() => assertSlotNameTransition(before, value, transition));
    }
    const duplicated = structuredClone(transition);
    duplicated.edits.push(duplicated.edits[0]);
    assert.throws(() => assertSlotNameTransition(before, after, duplicated));
  }
});

test("input, provider, cause, receipt and qualification metadata are closed", () => {
  for (const change of [
    (value: any) => (value.rows[0].inputs[0].sha256 = "0".repeat(64)),
    (value: any) => (value.provider.workspaceVueVersion = "3.5.45"),
    (value: any) => (value.rows[2].current.receipt.diagnosticSha256 = "0".repeat(64)),
    (value: any) => value.cause.paths.pop(),
    (value: any) => (value.observations.qualificationCredit = true),
    (value: any) => (value.scope.thirdPartyRoleCredit = true),
    (value: any) => (value.vue2Profile.newAnyExpansion = true),
  ]) {
    const value = structuredClone(book);
    change(value);
    assert.throws(() => loadSnapshotBook(Buffer.from(`${JSON.stringify(value, null, 2)}\n`), read));
  }
  for (const image of [
    ...book.captured,
    ...book.cause.paths.map((image) => ({ ...image, path: image.preservedPath })),
  ]) {
    assert.throws(
      () =>
        validateSnapshotBook(book, (file) =>
          file === image.path ? Buffer.from("changed provider/cause/raw packet") : read(file),
        ),
      image.path,
    );
  }
});

test("Vue2 grammar evidence and finite builtin bridge retain rejecting controls", () => {
  const base = "tests/_fixtures/check-snapshot-successors-463bb/";
  const grammar = JSON.parse(read(`${base}vue2-parse-controls.json.txt`).toString());
  assert.equal(grammar.packages[0].version, "2.6.14");
  assert.deepEqual(grammar.validErrors, []);
  assert.equal(grammar.invalidErrors.length, 1);
  assert.deepEqual(deserialize(read(`${base}vue2-valid-compiler-result.v8`)).errors, []);
  assert.equal(deserialize(read(`${base}vue2-invalid-compiler-result.v8`)).errors.length, 1);
  const bridge = read(
    book.cause.paths.find(({ file }) => file.endsWith("/options_api_bridge.rs"))!.preservedPath,
  ).toString();
  assert.match(bridge, /type \$Vue2InstanceApi = \{ readonly \[K in /);
  assert.match(bridge, /ts\.push_str\(" & \$Vue2InstanceApi"\)/);
  assert.equal(book.vue2Profile.finiteBridgeHasIndexSignature, false);
  assert.equal(book.vue2Profile.independentVue2DeclarationTypeOracleCredit, false);
  const tap = read(`${base}vue2-elm-original.tap.txt`).toString();
  assert.match(tap, /✔ vue2-elm accepts the defined JS mixin method and rejects a misspelled call/);
  assert.match(tap, /✔ vue2-elm detects and repairs an exact authored JavaScript type error/);
});

test("public slots preserve the entire diagnostic receipt for both defineSlots fixtures", () => {
  for (const id of ["compiler-macros", "typecheck-errors"] as const) {
    const original = book.rows.find((row) => row.id === id)!.previous.receipt!;
    const previous = readDisplayNameSnapshotSuccessor(root, id, original);
    const current = readPublicSlotSnapshotSuccessor(root, id, original);
    assert.notEqual(current.receipt.snapshotSha256, previous.receipt.snapshotSha256);
    assert.deepEqual(
      { ...current.receipt, snapshotSha256: previous.receipt.snapshotSha256 },
      previous.receipt,
    );
  }
});
