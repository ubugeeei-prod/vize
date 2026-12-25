import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  metadata,
  readRepoFile,
  repoRoot,
  workspacePackage,
} from "./support/davinci-stage-dependencies.ts";

const domStageDeps = new Set([
  "vize_shared_lib",
  "vize_ir_l1_to_l2",
  "vize_ir_l2",
  "vize_compiler_emitter",
]);
const compilerOptionsProjectedToS2 = [
  "mode",
  "prefix_identifiers",
  "hoist_static",
  "cache_handlers",
  "scope_id",
  "comments",
  "component_name",
  "experimental_in_tag_comments",
  "inline",
  "binding_metadata",
  "is_ts",
];
// A template that may bind a declared directive takes the compatibility lane.
const compilerOptionsHandledAroundS2 = ["source_map", "directive_contracts"];
const compilerOptionsHeldAtDefault = [
  "ssr",
  "experimental_patterned_template",
  "custom_renderer",
  "dialect",
  "script_tables",
];
const s2EmitOptionFields = [
  "mode",
  "runtime_module_name",
  "runtime_global_name",
  "prefix_identifiers",
  "hoist_static",
  "inline",
  "component_name",
  "cache_handlers",
  "hoisted_scope_id",
  "scope_id",
  "is_ts",
  "comments",
  "experimental_in_tag_comments",
  "custom_element_patterns",
  "custom_element_predicate",
  "bindings",
];
const codegenOptionsOwnedByDomCompiler = [
  "mode",
  "prefix_identifiers",
  "source_map",
  "component_name",
  "scope_id",
  "ssr",
  "is_ts",
  "inline",
  "binding_metadata",
  "cache_handlers",
];
const codegenOptionsProjectedToS2 = ["runtime_module_name", "runtime_global_name"];
const codegenOptionsHandledAroundS2 = ["filename"];
const codegenOptionsNoopForDomS2 = ["optimize_imports"];

test("DOM compiler keeps the published L2 renderer available for profiling", () => {
  const dependencies = workspacePackage(metadata, "vize_compiler_vdom").dependencies;
  const productionStageDeps = dependencies
    .filter((dependency) => dependency.kind === null && domStageDeps.has(dependency.name))
    .map((dependency) => dependency.name)
    .sort();
  assert.deepEqual(productionStageDeps, [
    "vize_compiler_emitter",
    "vize_ir_l1_to_l2",
    "vize_shared_lib",
  ]);

  const witnessDeps = dependencies
    .filter((dependency) => dependency.kind === "dev" && domStageDeps.has(dependency.name))
    .map((dependency) => dependency.name)
    .sort();
  assert.deepEqual(witnessDeps, []);
});

test("source-map-disabled DOM compile records the L2 profiling counter", () => {
  const tmpDir = path.join(repoRoot, "target", "vize-tests", "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });

  const result = spawnSync(
    "cargo",
    [
      "test",
      "-p",
      "vize_compiler_vdom",
      "--test",
      "l2_profile",
      "profile_reports_real_l2_dom_walks",
      "--",
      "--exact",
    ],
    {
      cwd: repoRoot,
      encoding: "utf8",
      env: { ...process.env, TEMP: tmpDir, TMP: tmpDir, TMPDIR: tmpDir },
      maxBuffer: 64 * 1024 * 1024,
    },
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /profile_reports_real_l2_dom_walks \.\.\. ok/u);
});

test("DOM L2 production switch classifies every compiler option", () => {
  const fields = publicStructFieldNames(
    readRepoFile("compiler", "template", "vdom", "src", "options.rs"),
    "DomCompilerOptions",
  );

  assert.deepEqual(
    [...fields].sort(),
    [
      "mode",
      "prefix_identifiers",
      "hoist_static",
      "cache_handlers",
      "scope_id",
      "ssr",
      "source_map",
      "comments",
      "experimental_in_tag_comments",
      "experimental_patterned_template",
      "component_name",
      "inline",
      "custom_renderer",
      "binding_metadata",
      "is_ts",
      "dialect",
      "script_tables",
      "directive_contracts",
    ].sort(),
  );

  assert.deepEqual(
    sortedUnique([
      ...compilerOptionsProjectedToS2,
      ...compilerOptionsHandledAroundS2,
      ...compilerOptionsHeldAtDefault,
    ]),
    [...fields].sort(),
  );
});

test("DOM L2 emit options stay scoped to the supported switch surface", () => {
  assert.deepEqual(
    [
      ...publicStructFieldNames(
        readRepoFile("next", "emitter", "src", "targets", "dom", "artifact", "options.rs"),
        "DomEmitOptions",
      ),
    ].sort(),
    [...s2EmitOptionFields].sort(),
  );
});

test("DOM L2 production switch classifies every adapter codegen option", () => {
  const fields = publicStructFieldNames(
    readRepoFile("compiler", "template", "ast", "src", "options.rs"),
    "CodegenOptions",
  );

  assert.deepEqual(
    sortedUnique([
      ...codegenOptionsOwnedByDomCompiler,
      ...codegenOptionsProjectedToS2,
      ...codegenOptionsHandledAroundS2,
      ...codegenOptionsNoopForDomS2,
    ]),
    [...fields].sort(),
  );
});

test("DOM production selector has no live env lane override", () => {
  const removedEnvName = ["VIZE", "DAVINCI", "DOM"].join("_");
  const removedFlagSymbol = ["DOM", "LANE", "FLAG"].join("_");
  const removedSelectorFn = ["dom", "lane", "selection"].join("_");
  const removedSelectorType = ["Dom", "Lane", "Selection"].join("");
  const liveSources = [
    ["compiler", "template", "vdom", "src", "compile.rs"],
    ["compiler", "template", "vdom", "src", "compile", "sfc.rs"],
    ["compiler", "template", "vdom", "src", "compile", "stage_options.rs"],
    ["next", "emitter", "src", "targets", "dom", "artifact.rs"],
    ["next", "l1_to_l2", "src", "lib.rs"],
  ] as const;

  for (const sourcePath of liveSources) {
    const label = sourcePath.join("/");
    const source = readRepoFile(...sourcePath);
    assert.doesNotMatch(source, new RegExp(removedEnvName, "u"), label);
    assert.doesNotMatch(source, new RegExp(removedFlagSymbol, "u"), label);
    assert.doesNotMatch(source, new RegExp(removedSelectorFn, "u"), label);
    assert.doesNotMatch(source, new RegExp(removedSelectorType, "u"), label);
    assert.doesNotMatch(source, /\bstd::env::var(?:_os)?\s*\(/u, label);
  }
});

test("DOM SFC parser-backed sections do not force legacy codegen", () => {
  const source = readRepoFile("compiler", "template", "vdom", "src", "compile", "sfc.rs");

  assert.match(
    source,
    /if use_l2_emit\s*&& !codegen_opts\.source_map\s*&& selector::l2_sfc_fast_path_supported_source\(source\)/u,
    "the direct SFC fast path guard must stay explicit",
  );
  assert.doesNotMatch(
    source,
    /else\s+if\s+use_l2_emit\s*&&\s*!\s*fast_path_supported/u,
    "parser-backed SFC sections must stay eligible for L2 after recovery",
  );
});

function sortedUnique(values: string[]): string[] {
  const unique = new Set(values);
  assert.equal(unique.size, values.length, "option classification has duplicates");
  return [...unique].sort();
}

function publicStructFieldNames(source: string, structName: string): string[] {
  const declaration = new RegExp(String.raw`pub struct ${structName}(?:<[^>]+>)?\s*\{`, "u").exec(
    source,
  );
  assert.ok(declaration, `missing ${structName} declaration`);

  const bodyStart = source.indexOf("{", declaration.index);
  const bodyEnd = matchingBraceIndex(source, bodyStart);
  const body = source.slice(bodyStart + 1, bodyEnd);
  return [...body.matchAll(/^\s*pub\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/gmu)].map(([, field]) => field);
}

function matchingBraceIndex(source: string, start: number): number {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "{") {
      depth += 1;
    } else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  assert.fail("unterminated struct body");
}
