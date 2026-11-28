import assert from "node:assert/strict";
import { test } from "node:test";
import type { CargoDependency } from "../../tools/support/compat/davinci/directory-dependencies.ts";
import {
  assertDependencyReport,
  inspectLevelDependencies,
} from "../../tools/support/compat/davinci/level-dependencies.ts";
import {
  inspectStageDependencies,
  stageDependencies,
  stageDependencyClosure,
} from "../../tools/support/compat/davinci/stage-dependencies.ts";

type Declaration = CargoDependency & {
  optional: boolean;
  rename: string | null;
  path: string;
};

const policy = {
  schema: "vize.level-dependency-allowlist",
  version: 1,
  baselineRevision: "a".repeat(40),
  entries: [],
};

function fixture() {
  const packages = [...Object.keys(stageDependencies), "helper", "bridge"].map((name) => ({
    id: name,
    name,
    manifest_path: `/fixture/davinci/${name}/Cargo.toml`,
    targets: [{ name, kind: ["lib"] }],
    dependencies: (stageDependencies[name] ?? []).map((target): Declaration => ({
      name: target,
      kind: null,
      target: null,
      optional: false,
      rename: null,
      path: `/fixture/davinci/${target}`,
    })),
  }));
  const metadata = {
    workspace_root: "/fixture",
    workspace_members: packages.map((pkg) => pkg.id),
    packages,
  };
  const add = (from: string, to: string, extra: Partial<Declaration> = {}) => {
    const pkg = packages.find((candidate) => candidate.name === from);
    assert.ok(pkg, from);
    pkg.dependencies.push({
      name: to,
      kind: null,
      target: null,
      optional: false,
      rename: null,
      path: `/fixture/davinci/${to}`,
      ...extra,
    });
  };
  return { packages, metadata, add, report: () => inspectStageDependencies(metadata) };
}

test("all physical levels, conversions and the derive leaf have one acyclic role graph", () => {
  const value = fixture();
  assert.deepEqual(value.report(), []);
  assertDependencyReport(inspectLevelDependencies(value.metadata, policy));
  assert.deepEqual([...stageDependencyClosure("vize_l0")], ["vize_l0_derive"]);
  assert.ok(stageDependencyClosure("vize_l4").has("vize_l1_to_l2"));
});

for (const extra of [
  {},
  { kind: "build" },
  { optional: true },
  { target: "cfg(windows)" },
  { rename: "foundation" },
]) {
  test(`L0 cannot consume L4 through a declaration: ${JSON.stringify(extra)}`, () => {
    const value = fixture();
    value.add("vize_l0", "vize_l4", extra);
    assert.deepEqual(
      value.report().map((entry) => entry.path),
      [["vize_l0", "vize_l4"]],
    );
  });
}

for (const kind of [null, "build"]) {
  test(`the derive leaf cannot depend on L0 (${kind ?? "normal"})`, () => {
    const value = fixture();
    value.add("vize_l0_derive", "vize_l0", { kind });
    assert.deepEqual(
      value.report().map((entry) => entry.path),
      [["vize_l0_derive", "vize_l0"]],
    );
  });
}

test("conversion roles reject build edges that a coarse tier number would permit", () => {
  const value = fixture();
  value.add("vize_l1_to_l2", "vize_l3", { kind: "build" });
  assert.equal(value.report()[0]?.reason, "forbidden-stage-edge");
});

test("helpers cannot hide a reverse normal/build edge or loop forever", () => {
  const value = fixture();
  value.add("vize_l0", "helper");
  value.add("helper", "helper");
  value.add("helper", "vize_l4", { kind: "build", target: "cfg(windows)" });
  assert.deepEqual(
    value.report().map((entry) => entry.path),
    [["vize_l0", "helper", "vize_l4"]],
  );
});

test("dev-only differential oracles and downward helper paths remain permitted", () => {
  const value = fixture();
  value.add("vize_l0", "vize_l4", { kind: "dev" });
  value.add("vize_l3", "helper", { kind: "build" });
  value.add("helper", "vize_l1");
  assert.deepEqual(value.report(), []);
});

test("a new physical stage requires a declared dependency role", () => {
  const value = fixture();
  const name = "vize_l5";
  value.packages.push({
    id: name,
    name,
    manifest_path: `/fixture/davinci/${name}/Cargo.toml`,
    targets: [{ name, kind: ["lib"] }],
    dependencies: [],
  });
  value.metadata.workspace_members.push(name);
  assert.equal(value.report()[0]?.reason, "unregistered-stage");
});

test("an alias cannot replace an existing physical stage owner", () => {
  const value = fixture();
  assert.throws(
    () => inspectStageDependencies(value.metadata, { vize_l4: "helper" }),
    /physical stage owner/u,
  );
  assert.throws(
    () => inspectStageDependencies(value.metadata, { vize_l4: "vize_l0" }),
    /physical stage owner/u,
  );
});

for (const alias of ["vize_l5", "vize_l5_derive", "vize_l4_to_l5"]) {
  for (const transitive of [false, true]) {
    for (const extra of [{}, { kind: "build" }, { optional: true }, { target: "cfg(windows)" }]) {
      test(`unregistered alias ${alias} is rejected through ${transitive ? "helper" : "direct"} ${JSON.stringify(extra)}`, () => {
        const value = fixture();
        if (transitive) value.add("vize_l0", "bridge");
        value.add(transitive ? "bridge" : "vize_l0", "helper", {
          rename: alias,
          ...extra,
        });
        const expected = [
          {
            root: "vize_l0",
            path: transitive ? ["vize_l0", "bridge", "helper"] : ["vize_l0", "helper"],
            kind: extra.kind ?? null,
            target: extra.target ?? null,
            reason: "forbidden-stage-edge",
          },
          {
            root: "helper",
            path: ["helper"],
            kind: null,
            target: null,
            reason: "unregistered-stage",
          },
        ];
        assert.deepEqual(inspectStageDependencies(value.metadata, { [alias]: "helper" }), expected);
        // Exercise the actual inspector's dependency-to-alias-owner collection,
        // rather than supplying only a manually constructed role map.
        const report = inspectLevelDependencies(value.metadata, policy);
        assert.equal(report.aliases[alias], "helper");
        assert.deepEqual(report.stageViolations, expected);
        assert.throws(
          () => assertDependencyReport(report),
          /forbidden level dependency direction/u,
        );
      });
    }
  }
}

test("unregistered aliases preserve physical-owner and ambiguity checks", () => {
  const value = fixture();
  const name = "vize_l5";
  value.packages.push({
    id: name,
    name,
    manifest_path: `/fixture/davinci/${name}/Cargo.toml`,
    targets: [{ name, kind: ["lib"] }],
    dependencies: [],
  });
  value.metadata.workspace_members.push(name);
  assert.throws(
    () => inspectStageDependencies(value.metadata, { vize_l5: "helper" }),
    /physical stage owner/u,
  );
  assert.throws(
    () => inspectStageDependencies(value.metadata, { vize_l6: "vize_l0" }),
    /physical stage owner/u,
  );
  assert.throws(
    () => inspectStageDependencies(value.metadata, { vize_l6: "helper", vize_l7: "helper" }),
    /ambiguous level alias owner/u,
  );
});

test("a dev-only future-stage alias remains outside the shipping role graph", () => {
  const value = fixture();
  value.add("vize_l0", "helper", { kind: "dev", rename: "vize_l5" });
  const report = inspectLevelDependencies(value.metadata, policy);
  assert.deepEqual(report.aliases.vize_l5, undefined);
  assert.deepEqual(report.stageViolations, []);
  assertDependencyReport(report);
});
