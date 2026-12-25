import assert from "node:assert/strict";
import { test } from "node:test";
import { assertGreenCssModule } from "./test/css-module-assertions.ts";

void test("CSS module assertions decode ordinary and escaped identifiers", () => {
  assertGreenCssModule(".ordinary_foo { color: green; }", "ordinary_foo");
  assertGreenCssModule(".-\\38 mC8a_foo { color: green; }", "-8mC8a_foo");
  assertGreenCssModule(".\\38 mC8a_foo { color: green; }", "8mC8a_foo");
});

void test("CSS module assertions reject unrelated selectors, declarations and rules", () => {
  for (const css of [
    ".wrong_foo { color: green; }",
    ".expected_foo { color: red; }",
    ".expected_foo { color: green !important; }",
    ".expected_foo, .other { color: green; }",
    ".expected_foo { color: green; } .other { color: green; }",
    "@media (width > 1px) { .expected_foo { color: green; } }",
  ])
    assert.throws(() => assertGreenCssModule(css, "expected_foo"), css);
});
