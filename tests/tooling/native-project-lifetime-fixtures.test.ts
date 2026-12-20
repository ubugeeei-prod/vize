import assert from "node:assert/strict";
import test from "node:test";
import {
  newAttachedSnapshotCases,
  newDerivedSnapshotCases,
  newNativeProjectLifetimeCases,
} from "../../tools/support/compat/github/native-project-lifetime-fixtures.ts";

const noRead = () => {
  throw new Error("an unregistered closure must never read sources");
};
test("unregistered project lifetime changes receive no source admission", () => {
  const result = newNativeProjectLifetimeCases(undefined, undefined, noRead);
  assert.deepEqual(result.ids, []);
  assert.equal(result.sources.size, 0);
  assert.throws(
    () =>
      newNativeProjectLifetimeCases(
        undefined,
        [{ id: "typechecker/protocol/native-project-lifetime-14549" }],
        noRead,
      ),
    /unreviewed project-lifetime closure/,
  );
});
test("historical project lifetime registration cannot be removed or changed or authorize another edit", () => {
  const historical = [{ id: "historical", sources: ["one"] }];
  assert.throws(() => newNativeProjectLifetimeCases(historical, undefined, noRead), /historical/);
  assert.throws(
    () =>
      newNativeProjectLifetimeCases(historical, [{ id: "historical", sources: ["two"] }], noRead),
    /historical/,
  );
  const result = newNativeProjectLifetimeCases(historical, structuredClone(historical), noRead);
  assert.deepEqual(result.ids, []);
  assert.equal(result.sources.size, 0);
});

test("derived snapshot registration grants no historical or unrelated source credit", () => {
  assert.deepEqual(newDerivedSnapshotCases(undefined, undefined, noRead).ids, []);
  const historical = [{ id: "typechecker/protocol/derived-snapshot-14946" }];
  assert.throws(() => newDerivedSnapshotCases(undefined, historical, noRead), /unreviewed/);
  assert.throws(() => newDerivedSnapshotCases(historical, [], noRead), /historical/);
  assert.equal(
    newDerivedSnapshotCases(historical, structuredClone(historical), noRead).sources.size,
    0,
  );
});

test("attached snapshot registration grants no historical or unrelated source credit", () => {
  assert.deepEqual(newAttachedSnapshotCases(undefined, undefined, noRead).ids, []);
  const historical = [{ id: "typechecker/protocol/attached-snapshot-14946" }];
  assert.throws(() => newAttachedSnapshotCases(undefined, historical, noRead), /unreviewed/);
  assert.throws(() => newAttachedSnapshotCases(historical, [], noRead), /historical/);
  assert.equal(
    newAttachedSnapshotCases(historical, structuredClone(historical), noRead).sources.size,
    0,
  );
});
