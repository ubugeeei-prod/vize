import assert from "node:assert/strict";
import test from "node:test";
import { ABSOLUTE_CONTROL_NAMES, verifyAbsoluteControls } from "./verify-absolute-controls.ts";
test("actual absolute-control guard refuses missing renamed skipped failed or incomplete Linux results", () => {
  const tap = [
    "TAP version 13",
    ...ABSOLUTE_CONTROL_NAMES.map((name, i) => `ok ${i + 1} - ${name}`),
    "1..5",
    "# tests 5",
    "# pass 5",
    "# fail 0",
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
    "",
  ].join("\n");
  verifyAbsoluteControls(tap);
  for (const changed of [
    tap.replace(ABSOLUTE_CONTROL_NAMES[0], "wrong test"),
    tap.replace("1..5", "1..4"),
    tap.replace("# skipped 0", "# skipped 1"),
    tap.replace("# fail 0", "# fail 1"),
    tap.replace(
      `ok 2 - ${ABSOLUTE_CONTROL_NAMES[1]}`,
      `ok 2 - ${ABSOLUTE_CONTROL_NAMES[1]} # SKIP linux`,
    ),
    tap.replace("# pass 5", "# pass 4"),
  ])
    assert.throws(() => verifyAbsoluteControls(changed));
});
