import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { loadRegistry } from "../../.x/benchmarks/scripts/instruction-counts-lib.mjs";
import {
  formatterInstructionSuites,
  levelInstructionSuites,
} from "../../.x/benchmarks/scripts/instruction-counts-suites.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const original = fs.readFileSync(path.join(root, "formatter/formatter/benches/formatter.rs"));
const formatterIds = [
  "formatter_sfc_simple",
  "formatter_sfc_reuse",
  "formatter_script_large",
  "formatter_template_complex",
];

void test("instruction inputs retain all three complete original formatter benchmark bodies", () => {
  assert.equal(original.length, 5230);
  assert.equal(
    createHash("sha256").update(original).digest("hex"),
    "c9fc93a6d4807e6b84c5680c029e4e8ba013240d329f399768fa955bb4b0ae39",
    "original history source S021 must remain byte-identical",
  );
  const declarations = [
    ...original.toString("utf8").matchAll(/const ([A-Z_]+): &str = r#"([\s\S]*?)"#;/g),
  ];
  assert.deepEqual(
    declarations.map((match) => match[1]),
    ["SIMPLE_SFC", "LARGE_SCRIPT", "COMPLEX_TEMPLATE"],
  );
  const copies = ["simple-sfc.txt", "large-script.txt", "complex-template.txt"];
  const sizes = [454, 1083, 1279];
  for (const [index, declaration] of declarations.entries()) {
    const expected = Buffer.from(declaration[2]);
    const actual = fs.readFileSync(
      path.join(root, "formatter/formatter/benches/fixtures/formatter", copies[index]),
    );
    assert.equal(actual.length, sizes[index]);
    assert.deepEqual(actual, expected, `${declaration[1]} must retain leading/trailing bytes`);
  }
});

void test("formatter collection is separate from the fifteen-suite level gate", () => {
  assert.deepEqual(formatterInstructionSuites(), [["vize_formatter", "formatter_instructions"]]);
  assert.deepEqual(
    levelInstructionSuites(root).map(([pkg, bench]) => [
      pkg,
      pkg === "vize_ir_l1_to_l2" && bench === "davinci_storage" ? "l1_to_l2_storage" : bench,
    ]),
    [
      ["davinci_harness", "selfcheck"],
      ["vize_parser", "davinci"],
      ["vize_semantic", "davinci"],
      ["vize_atelier_core", "davinci"],
      ["vize_compiler_vdom", "davinci"],
      ["vize_compiler_vapor", "davinci"],
      ["vize_compiler_ssr", "davinci"],
      ["vize_compiler_jsx", "levels"],
      ["vize_shared_lib", "pass_runtime"],
      ["vize_shared_lib", "fact_runtime"],
      ["vize_ir_l1_to_l2", "l1_to_l2_storage"],
      ["vize_linter", "davinci_markup"],
      ["vize_linter", "davinci_script_lint"],
      ["vize_linter", "davinci_plugin_batch"],
      ["vize_gallery", "davinci_art"],
    ],
  );
  const levelRegistry = loadRegistry(path.join(root, "docs/next/plan/budgets.toml"));
  const formatterRegistry = loadRegistry(
    path.join(root, "docs/next/plan/formatter-instruction-registry.toml"),
  );
  assert.deepEqual([...formatterRegistry], formatterIds);
  for (const id of formatterIds) assert.ok(!levelRegistry.has(id));
  const registryText = fs.readFileSync(
    path.join(root, "docs/next/plan/formatter-instruction-registry.toml"),
    "utf8",
  );
  assert.doesNotMatch(registryText, /allocs\s*=|alloc_bytes_peak\s*=|instructions\s*=/);
});

void test("formatter mode refuses missing real measured caps instead of borrowing level ceilings", () => {
  const child = spawnSync(
    process.execPath,
    [
      ".x/benchmarks/scripts/instruction-counts.mjs",
      "--formatter",
      "--verify-budgets",
      "--budgets",
      "does-not-exist-formatter-caps.toml",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(child.status, 1);
  assert.match(child.stderr, /does-not-exist-formatter-caps.toml/);
  const foreign = spawnSync(
    process.execPath,
    [
      ".x/benchmarks/scripts/instruction-counts.mjs",
      "--formatter",
      "--verify-budgets",
      "--budgets",
      "docs/next/plan/instruction-budgets.toml",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(foreign.status, 1);
  assert.match(foreign.stderr, /missing.*formatter_sfc_simple.*unregistered/);
});
