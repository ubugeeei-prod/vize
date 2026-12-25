import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import "./support/stage-identifiers.ts";
import "./support/carton-role-aliases.ts";
import {
  assertAllowlistRatchet,
  assertProductAllowlistRatchet,
  assertDependencyReport,
  combineProductAllowlists,
  initialCanonProductAllowlist,
  initialGlyphProductAllowlist,
  initialPatinaProductAllowlist,
  initialEntries,
  inspectLevelDependencies,
  policyPath,
  productPolicies,
  readBaseAllowlist,
  readMetadata,
  repoRoot,
  validateAllowlist,
  validateProductAllowlist,
} from "../../.x/support/compat/next/level-dependencies.ts";

import { fixture, rejectsPath } from "./support/level-dependencies.mjs";

const levels = ["l1", "l1_to_l2", "l2", "l2_to_l3"].map((level) => `vize_ir_${level}`);

void test("three actual entries produce five witnesses and include both alias owners", () => {
  const value = fixture(),
    report = value.report();
  assertDependencyReport(report);
  assert.equal(report.exceptions, 3);
  assert.equal(report.witnesses.length, 5);
  assert.deepEqual(
    report.roots.map(({ name }) => name),
    ["vize_carton", "vize_impeto", ...levels],
  );
  assert.equal(report.aliases.vize_shared_lib, "vize_carton");
  assert.equal(report.aliases.vize_ir_l3, "vize_impeto");
  assert.ok(report.unknown.some((entry) => entry.includes("physical L4")));
});

for (const owner of ["vize_carton", "vize_impeto"]) {
  void test("legacy normal dependency of alias owner " + owner + " is rejected", () => {
    rejectsPath(
      ({ add }) => add(owner, "vize_ast"),
      ({ root, edge }) => root === owner && edge.from === owner,
    );
  });
}

void test("canonical L3 package replaces its old alias owner without expanding debt", () => {
  const value = fixture(),
    old = value.pkg("vize_impeto");
  old.name = "vize_ir_l3";
  old.manifest_path = "/fixtures/next/l3/Cargo.toml";
  const { dependencies } = value.pkg("vize_ir_l2_to_l3");
  const dep = dependencies.find((entry) => entry.name === "vize_impeto");
  Object.assign(dep, { name: "vize_ir_l3", rename: null, path: "/fixtures/next/l3" });
  const report = value.report();
  assertDependencyReport(report);
  assert.ok(report.roots.some(({ name }) => name === "vize_ir_l3"));
  assert.ok(!report.roots.some(({ name }) => name === "vize_impeto"));
  assert.equal(report.exceptions, 3);
});

void test("renaming an existing legacy import does not reuse its exception", () => {
  rejectsPath(
    ({ pkg }) => {
      pkg("vize_ir_l1").dependencies.find((entry) => entry.name === "vize_parser").rename = "lexer";
    },
    ({ edge }) => edge.to === "vize_parser" && edge.rename === "lexer",
  );
});

void test("renaming a legacy package to a level alias cannot hide its identity", () => {
  const value = fixture();
  value.add("helper", "vize_parser", { rename: "vize_ir_l4" });
  assert.throws(value.report, /level alias hides a legacy/u);
});

void test("a build dependency cannot hide a legacy package behind a stage alias", () => {
  const value = fixture();
  value.add("vize_ir_l2", "vize_ast", { kind: "build", rename: "vize_ir_l4" });
  assert.throws(value.report, /level alias hides a legacy/u);
});

void test("an external build declaration cannot invent an unowned stage", () => {
  const value = fixture();
  value.add("vize_ir_l2", "vize_ir_l5", { kind: "build" });
  delete value.pkg("vize_ir_l2").dependencies.at(-1).path;
  assert.throws(value.report, /missing level alias owner/u);
});

void test("a registry declaration cannot reuse a measured workspace exception", () => {
  rejectsPath(
    ({ pkg }) => {
      delete pkg("vize_ir_l1").dependencies.find((entry) => entry.name === "vize_parser").path;
    },
    ({ edge }) => edge.to === "vize_parser" && !edge.workspace,
  );
});

void test("invalid or missing comparison-base evidence fails", () => {
  assert.throws(() => readBaseAllowlist(repoRoot, "main"), /full comparison base/u);
  assert.throws(() => readBaseAllowlist(repoRoot, "0".repeat(40)));
});

void test("target-specific normal dependencies are checked even on another host", () => {
  rejectsPath(
    ({ add }) => add("vize_ir_l2", "vize_ast", { target: "cfg(windows)" }),
    ({ edge }) => edge.target === "cfg(windows)",
  );
});

void test("inactive optional normal dependencies remain prohibited", () => {
  rejectsPath(
    ({ add }) => add("vize_ir_l2", "vize_semantic", { optional: true }),
    ({ edge }) => edge.to === "vize_semantic" && edge.optional,
  );
});

void test("a newly introduced level root cannot inherit a known legacy exception", () => {
  const value = fixture();
  value.addPackage("vize_ir_l4");
  value.add("vize_ir_l4", "vize_ir_l1");
  const report = value.report();
  assert.deepEqual(
    report.unlisted.map(({ root, edge }) => [root, edge.to]),
    [
      ["vize_ir_l4", "vize_ast"],
      ["vize_ir_l4", "vize_parser"],
    ],
  );
  assert.throws(() => assertDependencyReport(report), /new protected-root-to-legacy/u);
});

void test("Glyph is a protected product root with one exact shrinking migration permission", () => {
  const value = fixture(),
    product = structuredClone(initialGlyphProductAllowlist);
  value.add("vize_formatter", "vize_compiler_sfc");
  const combined = validateAllowlist({
    ...value.policy,
    entries: [...value.policy.entries, ...product.entries],
  });
  const report = inspectLevelDependencies(value.metadata, combined, [product.root]);
  assertDependencyReport(report);
  assert.deepEqual(report.protectedProducts, ["vize_formatter"]);
  assert.ok(
    report.witnesses.some(
      ({ root, edge, path: route }) =>
        root === "vize_formatter" &&
        edge.from === "vize_formatter" &&
        edge.to === "vize_compiler_sfc" &&
        route.join("/") === "vize_formatter/vize_compiler_sfc",
    ),
  );

  value.add("vize_formatter", "helper");
  value.add("helper", "vize_semantic");
  const expanded = inspectLevelDependencies(value.metadata, combined, [product.root]);
  assert.ok(
    expanded.unlisted.some(
      ({ root, edge, path: route }) =>
        root === "vize_formatter" &&
        edge.from === "helper" &&
        edge.to === "vize_semantic" &&
        route.join("/") === "vize_formatter/helper/vize_semantic",
    ),
  );
  assert.throws(() => assertDependencyReport(expanded), /new protected-root-to-legacy/u);
});

void test("Patina is protected across its direct and inherited Canon legacy paths", () => {
  const value = fixture();
  for (const entry of initialGlyphProductAllowlist.entries) value.add(entry.from, entry.to);
  value.add("vize_linter", "vize_typechecker_generator", {
    target: 'cfg(not(target_arch = "wasm32"))',
  });
  for (const rules of ["vize_linter_rule", "vize_linter_builtin_rules"])
    value.add("vize_linter", rules);
  for (const entry of initialPatinaProductAllowlist.entries) value.add(entry.from, entry.to);
  const products = combineProductAllowlists([
    initialGlyphProductAllowlist,
    initialPatinaProductAllowlist,
  ]);
  const combined = validateAllowlist({
    ...value.policy,
    entries: [...value.policy.entries, ...products.entries],
  });
  const report = inspectLevelDependencies(value.metadata, combined, products.roots);
  assertDependencyReport(report);
  assert.deepEqual(report.protectedProducts, ["vize_formatter", "vize_linter"]);
  assert.equal(report.witnesses.filter(({ root }) => root === "vize_linter").length, 19);
  assert.ok(
    report.witnesses.some(
      ({ root, edge, path: route }) =>
        root === "vize_linter" &&
        edge.from === "vize_typechecker_generator" &&
        edge.to === "vize_atelier_core" &&
        route.join("/") === "vize_linter/vize_typechecker_generator/vize_atelier_core",
    ),
  );

  value.add("vize_linter", "helper");
  value.add("helper", "vize_atelier_core");
  const expanded = inspectLevelDependencies(value.metadata, combined, products.roots);
  assert.ok(
    expanded.unlisted.some(
      ({ root, edge, path: route }) =>
        root === "vize_linter" &&
        edge.from === "helper" &&
        edge.to === "vize_atelier_core" &&
        route.join("/") === "vize_linter/helper/vize_atelier_core",
    ),
  );
  assert.throws(() => assertDependencyReport(expanded), /new protected-root-to-legacy/u);
});

void test("Canon and Maestro are protected across their direct and inherited legacy paths", () => {
  const value = fixture();
  value.add("vize_linter", "vize_typechecker_generator", {
    target: 'cfg(not(target_arch = "wasm32"))',
  });
  value.add("vize_typechecker", "vize_typechecker_generator");
  value.add("vize_typechecker", "vize_typechecker_projector");
  for (const product of [
    "vize_typechecker",
    "vize_typechecker_generator",
    "vize_typechecker_session",
    "vize_formatter",
    "vize_incremental",
    "vize_gallery",
    "vize_linter",
  ])
    value.add("vize_language_server", product);
  for (const rules of ["vize_linter_rule", "vize_linter_builtin_rules"])
    value.add("vize_linter", rules);
  const initials = productPolicies.map(({ initial }) => initial);
  const edges = new Set(
    initials.flatMap(({ entries }) => entries.map(({ from, to }) => from + ">" + to)),
  );
  for (const edge of edges) value.add(...edge.split(">"));
  const products = combineProductAllowlists(initials);
  const combined = validateAllowlist({
    ...value.policy,
    entries: [...value.policy.entries, ...products.entries],
  });
  const report = inspectLevelDependencies(value.metadata, combined, products.roots);
  assertDependencyReport(report);
  assert.deepEqual(report.protectedProducts, [
    "vize_formatter",
    "vize_language_server",
    "vize_linter",
    "vize_typechecker",
  ]);
  const count = (root) => report.witnesses.filter((witness) => witness.root === root).length;
  assert.deepEqual([count("vize_typechecker"), count("vize_language_server")], [16, 42]);
  assert.ok(
    report.witnesses.some(
      ({ root, path: route }) =>
        root === "vize_language_server" &&
        route.join("/") === "vize_language_server/vize_incremental/vize_ast",
    ),
  );

  value.add("vize_typechecker_generator", "helper");
  value.add("helper", "vize_semantic_project");
  const expanded = inspectLevelDependencies(value.metadata, combined, products.roots);
  assert.deepEqual(
    expanded.unlisted.map(({ root, path: route }) => root + ":" + route.join("/")).sort(),
    [
      "vize_language_server:vize_language_server/vize_typechecker_generator/helper/vize_semantic_project",
      "vize_linter:vize_linter/vize_typechecker_generator/helper/vize_semantic_project",
      "vize_typechecker:vize_typechecker/vize_typechecker_generator/helper/vize_semantic_project",
    ],
  );
  assert.throws(() => assertDependencyReport(expanded), /new protected-root-to-legacy/u);
});

for (const { initial } of productPolicies) {
  void test(`${initial.root} product policy fixes its root and only permits debt removal`, () => {
    const current = structuredClone(initial);
    assertProductAllowlistRatchet(current, initial);
    current.entries = [];
    assertProductAllowlistRatchet(current, initial);

    for (const change of [
      (policy) => {
        policy.root = policy.root === "vize_formatter" ? "vize_linter" : "vize_formatter";
      },
      (policy) => {
        policy.baselineRevision = "0".repeat(40);
      },
      (policy) => {
        policy.entries.push({ ...policy.entries[0], to: "vize_ast" });
      },
      (policy) => {
        const other = policy.root === "vize_formatter" ? "vize_linter" : "vize_formatter";
        policy.entries[0].roots = [other];
      },
    ]) {
      const changed = structuredClone(initial);
      change(changed);
      assert.throws(() => assertProductAllowlistRatchet(changed, initial));
    }
  });
}

void test("product policy composition merges the same legacy edge by protected root", () => {
  const combined = combineProductAllowlists([
    initialPatinaProductAllowlist,
    initialCanonProductAllowlist,
  ]);
  assert.deepEqual(combined.roots, ["vize_linter", "vize_typechecker"]);
  assert.deepEqual(combined.entries[0].roots, ["vize_linter", "vize_typechecker"]);
});

void test("a non-level helper cannot launder a new legacy entry", () => {
  rejectsPath(
    ({ add }) => {
      add("vize_ir_l2", "helper");
      add("helper", "vize_semantic");
    },
    ({ edge, path: route }) =>
      edge.from === "helper" && route.join("/") === "vize_ir_l2/helper/vize_semantic",
  );
});

void test("a new root reaching an existing L1 entry is rejected", () => {
  rejectsPath(
    ({ add }) => add("vize_ir_l2", "vize_ir_l1"),
    ({ root, edge }) => root === "vize_ir_l2" && edge.from === "vize_ir_l1",
  );
});

void test("dev oracle edges are excluded at every hop; build kind remains separate", () => {
  const value = fixture();
  value.add("vize_ir_l2", "helper");
  value.add("helper", "vize_ast", { kind: "dev" });
  value.add("vize_ir_l1_to_l2", "vize_semantic", { kind: "dev" });
  value.add("vize_ir_l2", "vize_parser", { kind: "build" });
  const report = value.report();
  assertDependencyReport(report);
  assert.equal(report.devOracleEdges, 1);
  assert.deepEqual(
    report.buildEdges.map(({ from, to }) => [from, to]),
    [["vize_ir_l2", "vize_parser"]],
  );
});

void test("a normal edge is not excused by an additional dev edge", () => {
  rejectsPath(
    ({ add }) => {
      add("vize_ir_l2", "vize_ast", { kind: "dev" });
      add("vize_ir_l2", "vize_ast");
    },
    ({ edge }) => edge.from === "vize_ir_l2" && edge.to === "vize_ast",
  );
});

void test("deleting an allowlist entry cannot hide a remaining dependency", () => {
  rejectsPath(
    ({ policy }) => {
      policy.entries = policy.entries.filter((entry) => entry.to !== "vize_parser");
    },
    ({ edge }) => edge.to === "vize_parser",
  );
});

void test("unused exception entries must be removed with their dependencies", () => {
  const value = fixture();
  value.pkg("vize_ir_l1").dependencies = value
    .pkg("vize_ir_l1")
    .dependencies.filter((dep) => dep.name !== "vize_parser");
  assert.throws(() => assertDependencyReport(value.report()), /remove stale/u);
  const old = structuredClone(value.policy);
  value.policy.entries = value.policy.entries.filter((entry) => entry.to !== "vize_parser");
  assertAllowlistRatchet(value.policy, old);
  const report = value.report();
  assertDependencyReport(report);
  assert.equal(report.exceptions, 2);
  assert.equal(report.witnesses.length, 3);
});

void test("unused root reachability must shrink without adding derived exceptions", () => {
  const value = fixture();
  value.pkg("vize_ir_l1_to_l2").dependencies = value
    .pkg("vize_ir_l1_to_l2")
    .dependencies.filter((dep) => dep.name !== "vize_ir_l1");
  assert.throws(() => assertDependencyReport(value.report()), /remove stale/u);
  const old = structuredClone(value.policy);
  for (const entry of value.policy.entries.filter((entry) => entry.from === "vize_ir_l1"))
    entry.roots = ["vize_ir_l1"];
  assertAllowlistRatchet(value.policy, old);
  assertDependencyReport(value.report());
});

for (const [name, change] of [
  ["entry", (policy) => policy.entries.push({ ...policy.entries[0], from: "vize_ir_l2" })],
  ["root", (policy) => policy.entries[0].roots.push("vize_ir_l2")],
  ["target", (policy) => Object.assign(policy.entries[0], { target: "cfg(windows)" })],
  ["optional", (policy) => Object.assign(policy.entries[0], { optional: true })],
  ["rename", (policy) => Object.assign(policy.entries[0], { rename: "lexer" })],
]) {
  void test("ratchet rejects an added or changed " + name, () => {
    const value = fixture(),
      old = structuredClone(value.policy);
    change(value.policy);
    assert.throws(() => assertAllowlistRatchet(value.policy, old), /may only shrink/u);
  });
}

void test("malformed, duplicate and untracked allowlist entries fail", () => {
  for (const change of [
    (policy) => {
      delete policy.entries;
    },
    (policy) => policy.entries.push(structuredClone(policy.entries[0])),
    (policy) => {
      policy.entries[0].roots.push(policy.entries[0].roots[0]);
    },
    (policy) => {
      policy.entries[0].reason = "";
    },
    (policy) => {
      delete policy.entries[0].optional;
    },
    (policy) => {
      policy.entries[0].hiddenPermission = true;
    },
  ]) {
    const value = fixture();
    change(value.policy);
    assert.throws(() => validateAllowlist(value.policy));
  }
});

void test("missing and ambiguous metadata identity fail instead of passing", () => {
  for (const change of [
    ({ metadata }) => {
      delete metadata.workspace_members;
    },
    ({ metadata }) => {
      metadata.workspace_members.push("missing@1");
    },
    ({ metadata }) => {
      metadata.packages[1].id = metadata.packages[0].id;
    },
    ({ pkg }) => {
      delete pkg("vize_ir_l1").dependencies[0].path;
    },
    ({ pkg }) => {
      delete pkg("vize_ir_l1").dependencies[0].target;
    },
    ({ pkg }) => {
      pkg("vize_ir_l1").dependencies[0].path = "/fixtures/compiler/template/ast";
    },
    ({ metadata }) => {
      metadata.packages[1].manifest_path = metadata.packages[0].manifest_path;
    },
  ]) {
    const value = fixture();
    change(value);
    assert.throws(value.report);
  }
});

void test("the real workspace metadata has no new or stale legacy permissions", () => {
  const policy = validateAllowlist(
    JSON.parse(readFileSync(path.join(repoRoot, policyPath), "utf8")),
  );
  const products = productPolicies.map(({ path: productPath, initial }) => {
    const product = validateProductAllowlist(
      JSON.parse(readFileSync(path.join(repoRoot, productPath), "utf8")),
    );
    assertProductAllowlistRatchet(product, initial);
    return product;
  });
  const product = combineProductAllowlists(products);
  assertAllowlistRatchet(policy, { entries: initialEntries });
  const report = inspectLevelDependencies(
    readMetadata(),
    validateAllowlist({ ...policy, entries: [...policy.entries, ...product.entries] }),
    product.roots,
  );
  assertDependencyReport(report);
  assert.ok(report.roots.length > 0);
  assert.deepEqual(report.protectedProducts, [
    "vize_formatter",
    "vize_language_server",
    "vize_linter",
    "vize_typechecker",
  ]);
});
