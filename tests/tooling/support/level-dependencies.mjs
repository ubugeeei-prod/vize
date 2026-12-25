import assert from "node:assert/strict";
import {
  assertDependencyReport,
  initialEntries,
  inspectLevelDependencies,
} from "../../../.x/support/compat/next/level-dependencies.ts";

const revision = "f59e69c38ecbead394ba30f0fdacb5f9c1b9fd04";
export function fixture() {
  const names = [
    "vize_carton",
    "vize_impeto",
    "vize_davinci",
    "vize_ir_l1",
    "vize_ir_l2",
    "vize_ir_l1_to_l2",
    "vize_ir_l2_to_l3",
    "vize_parser",
    "vize_ast",
    "vize_semantic",
    "vize_semantic_project",
    "vize_atelier_core",
    "vize_compiler_jsx",
    "vize_compiler_sfc",
    "vize_typechecker",
    "vize_typechecker_generator",
    "vize_typechecker_projector",
    "vize_content_mapper_typechecker",
    "vize_typechecker_session",
    "vize_formatter",
    "vize_incremental",
    "vize_language_server",
    "vize_gallery",
    "vize_linter",
    "vize_linter_rule",
    "vize_linter_builtin_rules",
    "helper",
  ];
  const packageFor = (name) => ({
    id: name + "@1",
    name,
    manifest_path: "/fixtures/crates/" + name + "/Cargo.toml",
    targets: [{ name, kind: ["lib"] }],
    dependencies: [],
  });
  const packages = names.map(packageFor);
  const metadata = {
    workspace_root: "/fixtures",
    workspace_members: packages.map((pkg) => pkg.id),
    packages,
  };
  const pkg = (name) => packages.find((entry) => entry.name === name);
  const addPackage = (name) => {
    const added = packageFor(name);
    packages.push(added);
    metadata.workspace_members.push(added.id);
  };
  const add = (from, to, options = {}) => {
    pkg(from).dependencies.push({
      name: to,
      kind: null,
      rename: null,
      target: null,
      optional: false,
      path: "/fixtures/crates/" + to,
      ...options,
    });
  };
  add("vize_ir_l1", "vize_carton", { rename: "vize_shared_lib" });
  add("vize_ir_l1", "vize_parser");
  add("vize_ir_l1", "vize_ast");
  add("vize_parser", "vize_ast");
  add("vize_ir_l2", "vize_davinci");
  add("vize_impeto", "vize_carton", { rename: "vize_shared_lib" });
  add("vize_ir_l1_to_l2", "vize_ir_l1");
  add("vize_ir_l1_to_l2", "vize_ast");
  add("vize_ir_l2_to_l3", "vize_ir_l2");
  add("vize_ir_l2_to_l3", "vize_impeto", { rename: "vize_ir_l3" });
  const policy = {
    schema: "vize.level-dependency-allowlist",
    version: 1,
    baselineRevision: revision,
    entries: structuredClone(initialEntries).map((entry) => ({
      ...entry,
      issue: 6831,
      reason: "Test existing debt removal.",
    })),
  };
  return {
    metadata,
    policy,
    pkg,
    add,
    addPackage,
    report: () => inspectLevelDependencies(metadata, policy),
  };
}

export function rejectsPath(change, expected) {
  const value = fixture();
  change(value);
  const report = value.report();
  assert.ok(report.unlisted.some(expected), JSON.stringify(report.unlisted));
  assert.throws(() => assertDependencyReport(report), /new protected-root-to-legacy/u);
}
