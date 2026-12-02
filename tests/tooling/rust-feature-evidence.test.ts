import assert from "node:assert/strict";
import { test } from "node:test";
import { assertRustFeatureTestEvidence } from "../../tools/support/ci/rust-feature-evidence.ts";

const required = ["moved::original_case", "moved::namespace_case"];
const complete = [
  "running 3 tests",
  "test moved::original_case ... ok",
  "test moved::namespace_case ... ok",
  "test optional_corpus ... ignored, requires original input manifest",
  "test result: ok. 2 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s",
  "",
].join("\n");

test("moved feature tests require their actual named harness successes", () => {
  assert.doesNotThrow(() => assertRustFeatureTestEvidence(complete, required));
  assert.doesNotThrow(() =>
    assertRustFeatureTestEvidence(complete.replaceAll("\n", "\r\n"), required),
  );
});

test("a genuine should-panic success retains the declared test identity", () => {
  const output = complete.replace(
    "test moved::namespace_case ... ok",
    "test moved::namespace_case - should panic ... ok",
  );
  assert.doesNotThrow(() => assertRustFeatureTestEvidence(output, required));
});

for (const [label, output] of [
  ["zero tests", "test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;"],
  ["a missing moved name", complete.replace("moved::namespace_case ... ok", "unrelated ... ok")],
  [
    "an ignored moved name",
    complete.replace("moved::namespace_case ... ok", "moved::namespace_case ... ignored"),
  ],
  ["a false larger count", complete.replace("2 passed", "3 passed")],
  ["a false smaller count", complete.replace("2 passed", "1 passed")],
  ["an omitted summary", complete.split("test result:")[0]!],
  ["two successful harnesses", complete + complete],
] as const)
  test(`moved feature evidence rejects ${label}`, () => {
    assert.throws(() => assertRustFeatureTestEvidence(output, required));
  });

test("a moved feature guard cannot silently become empty", () => {
  assert.throws(() => assertRustFeatureTestEvidence(complete, []), /guard is empty/u);
});
