import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertActualTestElf, assertOneActualTest, cargoRows } from "./correctness-contract.ts";
import { captureProcess } from "./capture-process.ts";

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

test("actual child output is retained before timeout and a failed capture receives no Rust credit", async () => {
  const root = mkdtempSync(join(tmpdir(), "canon-correctness-capture-"));
  try {
    for (const mode of ["ok", "timeout"] as const) {
      const stdout = join(root, `${mode}.out`),
        stderr = join(root, `${mode}.err`);
      const result = await captureProcess(
        process.execPath,
        [fileURLToPath(new URL("./process-fixture.ts", import.meta.url)), mode],
        { cwd: root, env: process.env, timeout: 500, stdout, stderr },
      );
      assert.equal(readFileSync(stdout, "utf8"), "persisted stdout before completion\n");
      assert.equal(readFileSync(stderr, "utf8"), "persisted stderr before completion\n");
      if (mode === "ok") {
        assert.equal(result.status, 0);
        assert.equal(result.error, null);
      } else {
        assert.equal(result.status, null);
        assert.equal(result.signal, "SIGKILL");
        assert(result.error);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Cargo event parsing refuses unknown nonblank output rather than silently filtering it", () => {
  assert.deepEqual(cargoRows('  \n{"reason":"build-finished","success":true}\n'), [
    { reason: "build-finished", success: true },
  ]);
  for (const value of ['unknown build output\n{"reason":"build-finished"}', "[]", "null"])
    assert.throws(() => cargoRows(value));
});

test("only the actual native default-feature library test ELF is admitted", () => {
  const artifact = {
    reason: "compiler-artifact",
    target: { name: "vize_canon" },
    profile: { test: true, debug_assertions: true, debuginfo: 0 },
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
    { ...artifact, profile: { ...artifact.profile, debug_assertions: false } },
    { ...artifact, profile: { ...artifact.profile, debuginfo: 2 } },
  ])
    assert.throws(() => assertActualTestElf(wrong));
});
