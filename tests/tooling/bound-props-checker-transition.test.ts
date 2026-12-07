import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { beforeBoundPropsChecker } from "../_helpers/bound-props-checker-transition.ts";

const fixture = new URL("../_fixtures/tooling/bound-props-checker/", import.meta.url);
const current = fs.readFileSync(new URL("current.ts.txt", fixture), "utf8");
const previous = fs.readFileSync(new URL("previous.ts.txt", fixture), "utf8");

test("the bound whole-props checker inverse restores the predecessor projection", () => {
  assert.notEqual(current, previous);
  assert.equal(beforeBoundPropsChecker(current), previous);
  assert.equal(beforeBoundPropsChecker(previous), previous);
});

test("authored names and string copies receive no checker byte restoration", () => {
  const authored = `type __vize_check_bound_3_ctor = string;\nconst example = ${JSON.stringify(current)};\n`;
  assert.equal(beforeBoundPropsChecker(authored), authored);
  assert.equal(beforeBoundPropsChecker(authored + current), authored + previous);
});

test("changed or incomplete checker witnesses cannot restore historical bytes", () => {
  for (const [from, to] of [
    ["1 extends __vize_check_bound_", "7 extends __vize_check_bound_"],
    ["// @ts-ignore An instance may lack the member.", "// An instance may lack the member."],
    ["__vize_check_bound_8_checker)(", "__vize_check_bound_99_checker)("],
  ] as const) {
    const changed = current.replace(from, to);
    assert.notEqual(changed, current);
    assert.throws(() => beforeBoundPropsChecker(changed));
  }
});
