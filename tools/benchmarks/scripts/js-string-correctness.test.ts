import assert from "node:assert/strict";
import test from "node:test";
import { validateFeatureTests, validateOracle, validateTestRun } from "./js-string-correctness.ts";
function packet(): { id: string; literal: string }[] {
  const all = Array.from({ length: 65536 }, (_, i) => i), adjacent = [0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x44, 0x38, 0x30, 0x30];
  const encode = (units: number[]): string => '"' + units.map((unit) => `\\u${unit.toString(16).padStart(4, "0")}`).join("") + '"';
  return [{ id: "all-code-units", literal: encode(all) }, { id: "adjacent-surrogates", literal: encode(adjacent) }];
}
test("independent oracle accepts all 65,545 exact JavaScript units", () => { assert.equal(validateOracle(JSON.stringify(packet())), 65545); });
test("oracle refuses lossy surrogate replacement", () => { const rows = packet(); const first = rows[0]; assert(first); first.literal = first.literal.replace("\\ud800", "\\ufffd"); assert.throws(() => validateOracle(JSON.stringify(rows))); });
test("oracle refuses missing row or truncated payload", () => { const rows = packet(); assert.throws(() => validateOracle(JSON.stringify(rows.slice(0, 1)))); const first = rows[0]; assert(first); first.literal = '"short"'; assert.throws(() => validateOracle(JSON.stringify(rows))); });
test("oracle refuses reordered semantic identities", () => { assert.throws(() => validateOracle(JSON.stringify(packet().reverse()))); });
const list = "a: test\nb: test\n\n2 tests, 0 benchmarks\n";
const good = "running 2 tests\ntest a ... ok\ntest b ... ignored, capture only\n\ntest result: ok. 1 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.00s\n";
test("whole binary inventory retains ignored capture without granting credit", () => { const result = validateTestRun(list, good); assert.equal(result.passed, 1); assert.equal(result.ignored, 1); });
test("test gate refuses missing, filtered, duplicate, empty or failed controls", () => { for (const stdout of [good.replace("test a ... ok\n", ""), good.replace("0 filtered out", "1 filtered out"), good.replace("test b ... ignored, capture only", "test a ... ignored"), good.replace("1 passed", "0 passed"), good.replace("0 failed", "1 failed")]) assert.throws(() => validateTestRun(list, stdout)); assert.throws(() => validateTestRun("", good)); });

test("default feature surface refuses any semantic test activation", () => {
  validateFeatureTests(["js_string::tests::escapes_js_string_literal_controls"], false);
  assert.throws(() => validateFeatureTests(["js_string::tests::semantic_utf8_values_preserve_existing_literal_bytes"], false));
});
test("opt-in feature requires every semantic test, never a partial suite", () => {
  const names = ["semantic_utf8_values_preserve_existing_literal_bytes", "semantic_utf16_keeps_lone_units_pairs_and_replacement_characters_distinct", "semantic_literals_publish_exact_code_units_for_runtime_oracle"].map((name) => "js_string::tests::" + name);
  validateFeatureTests(names, true); assert.throws(() => validateFeatureTests(names.slice(0, 2), true));
});
