import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import {
  dependency,
  metadata,
  readRepoFile,
  repoRoot,
  walkRustFiles,
  workspacePackage,
} from "./support/davinci-stage-dependencies.ts";

test("Davinci SSR compile path imports the L4 string-plan bridge", () => {
  for (const [dependencyName, rename] of [
    ["vize_shared_lib", null],
    ["vize_ir_l1", null],
    ["vize_ir_l1_to_l2", null],
    ["vize_ir_l2", null],
    ["vize_ir_l2_to_l3", null],
    ["vize_ir_l3", null],
  ] as const) {
    const dep = dependency(metadata, "vize_compiler_ssr", dependencyName, null);
    assert.equal(dep.rename, rename);
    assert.equal(dep.req, `=${workspacePackage(metadata, dependencyName).version}`);
  }

  const compile = readRepoFile("compiler", "template", "ssr", "src", "compile.rs");
  const compileInner = readRepoFile("compiler", "template", "ssr", "src", "compile", "inner.rs");
  const bridge = readRepoFile("compiler", "template", "ssr", "src", "l4.rs");
  const source = readRepoFile("compiler", "template", "ssr", "src", "l4", "source.rs");
  const select = readRepoFile("compiler", "template", "ssr", "src", "l4", "select.rs");
  const plan = readRepoFile("compiler", "template", "ssr", "src", "l4", "string_plan.rs");
  assert.match(compile, /mod inner;/u);
  assert.match(compileInner, /l4::select_ssr_lane_captured\(/u);
  assert.match(compileInner, /SsrL4Selection::Emitted/u);
  assert.match(bridge, /mod source;/u);
  assert.match(bridge, /pub\(crate\) use source::select_ssr_lane_captured/u);
  assert.match(source, /vize_ir_l1::markup::parse_with_options/u);
  assert.match(source, /vize_ir_l1_to_l2::lower/u);
  assert.match(source, /select::select_from_l2/u);
  assert.match(select, /vize_ir_l2_to_l3::lower/u);
  assert.match(select, /vize_ir_l3::verify::verify/u);
  assert.match(plan, /PartitionAnalysis/u);
  // JSX SSR builds L2 itself and enters the same plan lane first.
  const jsx = readRepoFile("compiler", "jsx", "src", "ssr.rs");
  assert.match(jsx, /compile_l2_to_ssr\(/u);
});

test("SSR L4 selection counters name every legacy reason", () => {
  const bridge = readRepoFile("compiler", "template", "ssr", "src", "l4.rs");
  const reasons = /pub\(crate\) enum LegacyReason \{(?<body>[^}]*)\}/u.exec(bridge)?.groups?.body;
  assert.ok(reasons, "l4.rs must declare the LegacyReason enum");
  const variants = [...reasons.matchAll(/^\s+(?<name>[A-Z][A-Za-z]+),$/gmu)].map(
    (match) => match.groups!.name,
  );
  assert.deepEqual(variants, [
    "Options",
    "Croquis",
    "SurfaceSemantics",
    "Operation",
    "Element",
    "Binding",
    "ExpressionOrEncoding",
    "Structure",
  ]);
  for (const counter of [
    "l4.ssr.accepted",
    "l4.ssr.rejected",
    "l4.ssr.legacy.options",
    "l4.ssr.legacy.croquis",
    "l4.ssr.legacy.surface_semantics",
    "l4.ssr.legacy.operation",
    "l4.ssr.legacy.element",
    "l4.ssr.legacy.binding",
    "l4.ssr.legacy.expression_or_encoding",
    "l4.ssr.legacy.structure",
  ]) {
    assert.ok(bridge.includes(`"${counter}"`), `l4.rs must record ${counter}`);
  }
});

test("the SSR plan emitter never reads the legacy template AST", () => {
  const emitRoot = path.join(repoRoot, "compiler", "template", "ssr", "src", "l4");
  const files = [path.join(emitRoot, "emit.rs"), ...walkRustFiles(path.join(emitRoot, "emit"))];
  const legacyAst =
    /\b(?:TemplateChildNode|ElementNode|RootNode|PropNode|DirectiveNode|ExpressionNode|vize_ast|vize_parser)\b/u;
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      legacyAst,
      `${path.relative(repoRoot, file)} must emit from the L4 plan, not the legacy AST`,
    );
  }
});
