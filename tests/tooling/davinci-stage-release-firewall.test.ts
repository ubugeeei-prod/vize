import assert from "node:assert/strict";
import { test } from "node:test";

import { metadata, workspacePackage, type Package } from "./support/davinci-stage-dependencies.ts";

const publishedDavinciStages = new Set([
  "vize_shared_lib",
  "vize_ir_l1",
  "vize_ir_l2",
  "vize_ir_l3",
  "vize_ir_l1_to_l2",
  "vize_ir_l2_to_l3",
]);
const publishedDifferentialAlias = ["davinci", "differential"].join("-");

function isPublishable(pkg: Package): boolean {
  return pkg.publish === null || pkg.publish.length > 0;
}

function versionRequirement(packageName: string): string {
  return `=${workspacePackage(metadata, packageName).version}`;
}

type FeatureOwner = Pick<Package, "dependencies">;

function featureDependencyKey(featureValue: string): string {
  return featureValue.replace(/^dep:/u, "").split(/[?/]/u, 1)[0];
}

function referencedWorkspaceFeaturePackage(pkg: FeatureOwner, featureValue: string): string | null {
  const dependencyKey = featureDependencyKey(featureValue);
  const dependency = pkg.dependencies.find(
    (dependency) => (dependency.rename ?? dependency.name) === dependencyKey,
  );
  return dependency?.name ?? null;
}

test("Feature values resolve unpublished stages through dependency keys", () => {
  const pkg: FeatureOwner = {
    dependencies: [
      {
        name: "vize_ir_l1_to_l2",
        features: [],
        rename: "stage_alias",
        kind: null,
        optional: true,
        req: "*",
      },
    ],
  };

  assert.equal(referencedWorkspaceFeaturePackage(pkg, "dep:stage_alias"), "vize_ir_l1_to_l2");
  assert.equal(referencedWorkspaceFeaturePackage(pkg, "stage_alias?/legacy"), "vize_ir_l1_to_l2");
  assert.equal(referencedWorkspaceFeaturePackage(pkg, "vize_ir_l1"), null);
  assert.equal(referencedWorkspaceFeaturePackage(pkg, "local_feature"), null);
});

test("Davinci stage crates are published before a production feature can select them", () => {
  for (const packageName of publishedDavinciStages) {
    assert.ok(
      isPublishable(workspacePackage(metadata, packageName)),
      `${packageName} is not publishable`,
    );
  }
});

test("DOM production keeps the published L2 renderer available for profiling", () => {
  const dom = workspacePackage(metadata, "vize_compiler_vdom");
  assert.deepEqual(dom.features, {
    legacy: ["vize_atelier_core/legacy"],
    // Test-only surface: exposes `compile_template_legacy_with_options` so
    // the DOM differential lanes have a real old side. Its value list is
    // empty, so unlike `legacy` it selects nothing at all — it cannot pull
    // an unpublished stage in, which is what this firewall exists to stop.
    // Asserted below rather than trusted from the name.
    "legacy-differential": [],
    // Published v0.429.1 spelling remains a temporary alias of the same
    // test-only lane; it does not select a new stage dependency.
    [publishedDifferentialAlias]: ["legacy-differential"],
  });
  assert.deepEqual(
    dom.features["legacy-differential"],
    [],
    "a test-only feature must select nothing",
  );
  assert.deepEqual(dom.features[publishedDifferentialAlias], ["legacy-differential"]);

  const stageEdges = dom.dependencies
    .filter((dependency) => publishedDavinciStages.has(dependency.name))
    .map((dependency) => ({
      name: dependency.name,
      kind: dependency.kind,
      req: dependency.req,
      rename: dependency.rename,
      optional: dependency.optional,
      features: dependency.features,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  assert.deepEqual(stageEdges, [
    {
      name: "vize_ir_l1_to_l2",
      kind: null,
      req: versionRequirement("vize_ir_l1_to_l2"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_shared_lib",
      kind: null,
      req: versionRequirement("vize_shared_lib"),
      rename: null,
      optional: false,
      features: [],
    },
  ]);

  // The profiled DOM renderer lives in `vize_compiler_emitter`. TypeScript templates are part
  // of the public DOM compiler contract, so it enables the opt-in erasure.
  const renderer = dom.dependencies.find(
    (dependency) => dependency.kind === null && dependency.name === "vize_compiler_emitter",
  );
  assert.deepEqual(
    renderer && { req: renderer.req, optional: renderer.optional, features: renderer.features },
    { req: versionRequirement("vize_compiler_emitter"), optional: false, features: ["typescript"] },
  );
});

test("Vapor production selects only published stages for the L3 bridge", () => {
  const stageEdges = workspacePackage(metadata, "vize_compiler_vapor")
    .dependencies.filter(
      (dependency) => dependency.kind === null && publishedDavinciStages.has(dependency.name),
    )
    .map((dependency) => ({
      name: dependency.name,
      req: dependency.req,
      rename: dependency.rename,
      optional: dependency.optional,
      features: dependency.features,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  assert.deepEqual(stageEdges, [
    {
      name: "vize_ir_l1",
      req: versionRequirement("vize_ir_l1"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l1_to_l2",
      req: versionRequirement("vize_ir_l1_to_l2"),
      rename: null,
      optional: false,
      features: [],
    },
    // Retained L2 expression ASTs move into the Vapor output arena.
    {
      name: "vize_ir_l2",
      req: versionRequirement("vize_ir_l2"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l2_to_l3",
      req: versionRequirement("vize_ir_l2_to_l3"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l3",
      req: versionRequirement("vize_ir_l3"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_shared_lib",
      req: versionRequirement("vize_shared_lib"),
      rename: null,
      optional: false,
      features: [],
    },
  ]);
});

test("SSR production selects only published stages for the L4 bridge", () => {
  const stageEdges = workspacePackage(metadata, "vize_compiler_ssr")
    .dependencies.filter(
      (dependency) => dependency.kind === null && publishedDavinciStages.has(dependency.name),
    )
    .map((dependency) => ({
      name: dependency.name,
      req: dependency.req,
      rename: dependency.rename,
      optional: dependency.optional,
      features: dependency.features,
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  // P3-8 emits from the L4 plan: L2 side tables are keyed by `vize_shared_lib`
  // node ids. The transform expression rewrite, which erases TypeScript like
  // the L2 DOM lane, now comes from `vize_compiler_emitter` with its `typescript` feature.
  assert.deepEqual(stageEdges, [
    {
      name: "vize_ir_l1",
      req: versionRequirement("vize_ir_l1"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l1_to_l2",
      req: versionRequirement("vize_ir_l1_to_l2"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l2",
      req: versionRequirement("vize_ir_l2"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l2_to_l3",
      req: versionRequirement("vize_ir_l2_to_l3"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_ir_l3",
      req: versionRequirement("vize_ir_l3"),
      rename: null,
      optional: false,
      features: [],
    },
    {
      name: "vize_shared_lib",
      req: versionRequirement("vize_shared_lib"),
      rename: null,
      optional: false,
      features: [],
    },
  ]);
});
