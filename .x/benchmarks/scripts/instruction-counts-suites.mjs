import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { rustPackageDirectory } from "../../support/repository-layout.ts";

export function levelInstructionSuites(root) {
  return [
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
  ].map(([pkg, bench]) => {
    // Target rename is bijective: probe ids, exact input bytes, windows and caps
    // stay fixed. Support either side until the move-only rename merges.
    if (pkg !== "vize_ir_l1_to_l2") return [pkg, bench];
    const directory = rustPackageDirectory(root, pkg);
    const matches = [bench, "davinci_storage"].filter(
      (name) =>
        directory !== undefined &&
        fs.existsSync(path.join(root, directory, "benches", `${name}.rs`)),
    );
    assert.equal(matches.length, 1, "level storage target rename must be bijective");
    return [pkg, matches[0]];
  });
}

export function formatterInstructionSuites() {
  return [["vize_formatter", "formatter_instructions"]];
}

/** The committed bench source a suite builds; its bytes pin synthetic inputs. */
export function instructionSuiteSource(root, [pkg, bench]) {
  const directory =
    pkg === "davinci_harness"
      ? ".x/benchmarks/crates/davinci_harness"
      : rustPackageDirectory(root, pkg);
  assert.ok(directory, `${pkg} is not a Rust package of this checkout`);
  return path.join(root, directory, "benches", `${bench}.rs`);
}
