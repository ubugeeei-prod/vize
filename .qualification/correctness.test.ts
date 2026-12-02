import assert from "node:assert/strict";
import test from "node:test";
import { assertActualTestElf, assertOneActualTest } from "./correctness-contract.ts";

const name =
  "virtual_ts::expressions::native_props::bindings::tests::retained_dynamic_key_keeps_its_import_and_owned_target_names";
const summary =
  "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s";
const log = `running 1 test\ntest ${name} ... ok\n\n${summary}\n`;

test("the exact Rust control must execute once with no ignored or filtered substitute", () => {
  assert.doesNotThrow(() => assertOneActualTest(log, name));
  for (const wrong of [
    "",
    log.replace(name, "some_other_test"),
    log.replace("1 passed", "0 passed"),
    log.replace("0 ignored", "1 ignored"),
    log.replace("0 measured", "1 measured"),
    log.replace(" ... ok", " ... ignored"),
    `${log}${log}`,
    log.replace("test result: ok", "test result: FAILED"),
  ])
    assert.throws(() => assertOneActualTest(wrong, name));
});

test("only the actual native default-feature library test ELF is admitted", () => {
  const artifact = {
    reason: "compiler-artifact",
    target: { name: "vize_canon" },
    profile: { test: true },
    features: ["default", "native"],
    executable: "/source/target/debug/deps/vize_canon-test",
  };
  assert.doesNotThrow(() => assertActualTestElf(artifact));
  for (const wrong of [
    { ...artifact, executable: null },
    { ...artifact, profile: { test: false } },
    { ...artifact, target: { name: "vize" } },
    { ...artifact, features: ["default"] },
    { ...artifact, features: ["default", "native", "profiling"] },
  ])
    assert.throws(() => assertActualTestElf(wrong));
});
