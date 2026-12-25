import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TYPECHECKER_WORKSPACE_AUXILIARY_TESTS as auxiliary,
  assertTypecheckerWorkspaceCases,
} from "../differential/typechecker-workspace-controls.ts";
import { passedFixtureTests } from "../differential/typechecker-shards.ts";
import { TYPECHECKER_TESTS } from "../differential/typechecker.ts";

const ids = Object.keys(auxiliary) as Array<keyof typeof auxiliary>;
const inventory = () => ({
  binaries: ids.map((id, index) => ({
    id,
    cases: [index === 0 ? "fixture" : "projection", ...auxiliary[id]]
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((name) => ({ name, ignored: false })),
  })),
});
const check = (value: ReturnType<typeof inventory>) =>
  assertTypecheckerWorkspaceCases(value, ["fixture"], ["projection"]);

test("workspace listings include the three auxiliary controls without admitting unknown cases", () => {
  check(inventory());
  for (const id of ids) {
    for (const name of [...auxiliary[id], id === ids[0] ? "fixture" : "projection"]) {
      const missing = inventory();
      missing.binaries.find((suite) => suite.id === id)!.cases = missing.binaries
        .find((suite) => suite.id === id)!
        .cases.filter((item) => item.name !== name);
      assert.throws(() => check(missing), `${id}: missing ${name}`);
      const ignored = inventory();
      ignored.binaries
        .find((suite) => suite.id === id)!
        .cases.find((item) => item.name === name)!.ignored = true;
      assert.throws(() => check(ignored), `${id}: ignored ${name}`);
    }
    const extra = inventory();
    extra.binaries
      .find((suite) => suite.id === id)!
      .cases.push({
        name: "support::unregistered_control",
        ignored: false,
      });
    assert.throws(() => check(extra), `${id}: unknown helper`);
    const duplicate = inventory();
    duplicate.binaries.push(structuredClone(duplicate.binaries.find((suite) => suite.id === id)!));
    assert.throws(() => check(duplicate), `${id}: duplicate binary`);
  }
});

test("auxiliary JUnit controls must pass exactly once and never become fixture credit", () => {
  const fixture = Object.values(TYPECHECKER_TESTS)[0];
  const control = auxiliary["vize_typechecker::fix_history_diagnostics"][0];
  const record = (name: string, body = "") =>
    `<testcase classname="vize_typechecker::fix_history_diagnostics" name="${name}">${body}</testcase>`;
  const packets = record(fixture) + record(control);
  assert.deepEqual(passedFixtureTests(packets, true), [fixture]);
  assert.throws(() => passedFixtureTests(packets), /unplanned Canon test identity/u);
  for (const body of ["<failure/>", "<error/>", "<skipped/>"])
    assert.throws(
      () => passedFixtureTests(record(fixture) + record(control, body), true),
      /Canon test did not actually pass/u,
    );
  assert.throws(
    () => passedFixtureTests(packets + record(control), true),
    /duplicate Canon JUnit identity/u,
  );
  assert.throws(
    () => passedFixtureTests(packets + record("support::unregistered_control"), true),
    /unplanned Canon test identity/u,
  );
});
