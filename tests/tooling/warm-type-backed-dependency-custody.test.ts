import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertChangedDependenciesBuilt,
  changedSourceDependencies,
} from "../performance/support/warm-type-backed-dependency-custody.ts";

test("qualified config and lint changes rebuild their actual dependencies on both sides", () => {
  const dependencies = changedSourceDependencies([
    "shared/shared_lib/src/config/model/linter_rule_options.rs",
    "linter/linter/src/linter/restricted_rules.rs",
    "language_tools/server/src/ide/diagnostics/linter_options.rs",
  ]);
  assert.deepEqual(dependencies, ["vize_shared_lib", "vize_linter"]);
  assert.deepEqual(changedSourceDependencies(["tests/tooling/receipt.test.ts"]), []);
  assert.deepEqual(changedSourceDependencies(["davinci/vize_l00/src/lib.rs"]), []);
  const artifacts = dependencies.map((name) => ({ target: { name }, fresh: false }));
  assert.doesNotThrow(() => assertChangedDependenciesBuilt(dependencies, artifacts));
  for (const side of ["before", "after"])
    for (const name of dependencies) {
      assert.throws(
        () =>
          assertChangedDependenciesBuilt(
            dependencies,
            artifacts.map((artifact) => ({
              ...artifact,
              fresh: artifact.target.name === name,
            })),
          ),
        /must actually compile/,
        `${side} cannot reuse a previous source's dependency`,
      );
      assert.throws(
        () =>
          assertChangedDependenciesBuilt(
            dependencies,
            artifacts.filter((artifact) => artifact.target.name !== name),
          ),
        /must supply an actual linked artifact/,
      );
    }
});

test("the path host move rebuilds both exact foundation owners", () => {
  const dependencies = changedSourceDependencies([
    "shared/shared_lib/src/lib.rs",
    "shared/carton/src/path.rs",
  ]);
  assert.deepEqual(dependencies, ["vize_shared_lib", "vize_carton"]);
  assert.deepEqual(changedSourceDependencies(["crates/vize_carton_other/src/path.rs"]), []);
  const artifacts = dependencies.map((name) => ({ target: { name }, fresh: false }));
  assert.doesNotThrow(() => assertChangedDependenciesBuilt(dependencies, artifacts));
  assert.throws(
    () => assertChangedDependenciesBuilt(dependencies, artifacts.slice(0, 1)),
    /changed vize_carton must supply an actual linked artifact/u,
  );
  assert.throws(
    () =>
      assertChangedDependenciesBuilt(
        dependencies,
        artifacts.map((artifact) => ({
          ...artifact,
          fresh: artifact.target.name === "vize_carton",
        })),
      ),
    /changed vize_carton must actually compile/u,
  );
});

test("changed Croquis macros cannot reuse the baseline analysis crate", () => {
  const dependencies = changedSourceDependencies([
    "semantic/semantic/src/macros/defaults.rs",
    "typechecker/typechecker/src/virtual_ts/props/mappings.rs",
  ]);
  assert.deepEqual(dependencies, ["vize_semantic"]);
  assert.deepEqual(changedSourceDependencies(["crates/vize_croquis_other/src/macros.rs"]), []);
  for (const side of ["before", "after"]) {
    assert.doesNotThrow(() =>
      assertChangedDependenciesBuilt(dependencies, [
        { target: { name: "vize_semantic" }, fresh: false },
      ]),
    );
    assert.throws(
      () =>
        assertChangedDependenciesBuilt(dependencies, [
          { target: { name: "vize_semantic" }, fresh: true },
        ]),
      /changed vize_semantic must actually compile/u,
      `${side} must execute the changed dependency compiler`,
    );
    assert.throws(
      () =>
        assertChangedDependenciesBuilt(dependencies, [
          { target: { name: "vize_typechecker" }, fresh: false },
        ]),
      /changed vize_semantic must supply an actual linked artifact/u,
    );
  }
});

test("changed Incremental descriptors refuse the baseline's cached metadata", () => {
  const dependencies = changedSourceDependencies([
    "shared/incremental/src/descriptor.rs",
    "shared/incremental/src/lib.rs",
    "language_tools/server/src/ide/workspace_symbols/descriptor.rs",
  ]);
  assert.deepEqual(dependencies, ["vize_incremental"]);
  assert.deepEqual(changedSourceDependencies(["crates/vize_incremental_other/src/lib.rs"]), []);
  for (const side of ["before", "after"]) {
    assert.doesNotThrow(() =>
      assertChangedDependenciesBuilt(dependencies, [
        { target: { name: "vize_incremental" }, fresh: false },
      ]),
    );
    assert.throws(
      () =>
        assertChangedDependenciesBuilt(dependencies, [
          { target: { name: "vize_incremental" }, fresh: true },
        ]),
      /changed vize_incremental must actually compile/u,
      `${side} cannot reuse the previous descriptor API metadata`,
    );
    assert.throws(
      () =>
        assertChangedDependenciesBuilt(dependencies, [
          { target: { name: "vize_language_server" }, fresh: false },
        ]),
      /changed vize_incremental must supply an actual linked artifact/u,
    );
  }
});
