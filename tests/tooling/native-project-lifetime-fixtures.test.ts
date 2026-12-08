import assert from "node:assert/strict";
import test from "node:test";
import { newNativeProjectLifetimeCases } from "../../tools/support/compat/github/native-project-lifetime-fixtures.ts";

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
