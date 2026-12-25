import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const libPath = path.join(repoRoot, "compiler", "legacy", "atelier_core", "src", "lib.rs");
const slotsModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "slots.rs",
);
const propsModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "props.rs",
);
const vIfModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "v_if.rs",
);
const vForModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "v_for.rs",
);
const contextModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "context.rs",
);
const componentBindingModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "component_binding.rs",
);
const childrenModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "children.rs",
);
const emitModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "emit.rs",
);
const expressionModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "expression.rs",
);
const generateModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "generate.rs",
);
const nodeModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "node.rs",
);
const patchFlagModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "patch_flag.rs",
);
const patchFlagStaticLiteralModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "patch_flag",
  "static_literal.rs",
);
const rootModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "root.rs",
);
const runtimeHelpersModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "runtime_helpers.rs",
);
const laneOptionsModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "options.rs",
);
const laneStructuralKeysModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "structural_keys.rs",
);
const laneContextModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "context.rs",
);
const laneModule = path.join(repoRoot, "compiler", "legacy", "atelier_core", "src", "lane.rs");
const laneElementModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "element.rs",
);
const laneExtensionsModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "extensions.rs",
);
const lanePatternedTemplateModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "patterned_template.rs",
);
const laneStructuralModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "structural.rs",
);
const laneTraverseModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "traverse.rs",
);
const sourceMapModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "source_map.rs",
);
const helpersModule = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "helpers.rs",
);
const slotsRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "slots",
);
const propsRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "props",
);
const vIfRoot = path.join(repoRoot, "compiler", "legacy", "atelier_core", "src", "codegen", "v_if");
const vForRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "v_for",
);
const contextRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "context",
);
const elementRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "element",
);
const expressionRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "expression",
);
const generateRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "generate",
);
const helpersRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "codegen",
  "helpers",
);
const stepsElementModule = path.join(repoRoot, "compiler/legacy/atelier_core/src/steps/element.rs");
const laneElementRoot = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "src",
  "lane",
  "element",
);
const testRoot = path.join(repoRoot, "compiler", "legacy", "atelier_core", "tests");
const benchPath = path.join(
  repoRoot,
  "compiler",
  "legacy",
  "atelier_core",
  "benches",
  "davinci.rs",
);
const require = createRequire(import.meta.url);
const toml = require("@iarna/toml") as { parse(source: string): unknown };

interface CargoDependency {
  readonly name: string;
  readonly rename: string | null;
  readonly path: string | null;
  readonly kind: string | null;
  readonly optional: boolean;
  readonly uses_default_features: boolean;
  readonly req: string;
}

interface CargoPackage {
  readonly name: string;
  readonly version: string;
  readonly dependencies: readonly CargoDependency[];
}

interface CargoMetadata {
  readonly packages: readonly CargoPackage[];
}

function asRecord(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, "object");
  assert.notEqual(value, null);
  assert.ok(!Array.isArray(value));
  return value as Record<string, unknown>;
}

function readToml(...segments: string[]): Record<string, unknown> {
  return asRecord(toml.parse(fs.readFileSync(path.join(repoRoot, ...segments), "utf8")));
}

function cargoMetadata(): CargoMetadata {
  return JSON.parse(
    execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1", "--locked"], {
      cwd: repoRoot,
      encoding: "utf8",
    }),
  ) as CargoMetadata;
}

function* rustFiles(directory: string): Generator<string> {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* rustFiles(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".rs")) {
      yield fullPath;
    }
  }
}

test("Atelier core migrated compiler slices import L0 storage through the stage alias", () => {
  const rootManifest = readToml("Cargo.toml");
  const coreManifest = readToml("compiler", "legacy", "atelier_core", "Cargo.toml");
  const workspaceDependencies = asRecord(asRecord(rootManifest.workspace).dependencies);
  const coreDependencies = asRecord(coreManifest.dependencies);
  const workspaceS0 = asRecord(workspaceDependencies.vize_shared_lib);
  const coreS0 = asRecord(coreDependencies.vize_shared_lib);

  assert.equal(workspaceS0.package, undefined);
  assert.equal(workspaceS0.path, "shared/shared_lib");
  assert.equal(coreS0.workspace, true);
  assert.ok(!Object.hasOwn(coreDependencies, "vize_carton"));

  const metadata = cargoMetadata();
  const cartonPackage = metadata.packages.find((pkg) => pkg.name === "vize_shared_lib");
  const corePackage = metadata.packages.find((pkg) => pkg.name === "vize_atelier_core");
  assert.ok(cartonPackage);
  assert.ok(corePackage);
  const s0Dependency = corePackage.dependencies.find(
    (dependency) => dependency.name === "vize_shared_lib" && dependency.rename === null,
  );
  assert.ok(s0Dependency);
  assert.equal(s0Dependency.path, path.join(repoRoot, "shared", "shared_lib"));
  assert.equal(s0Dependency.req, `=${cartonPackage.version}`);
  assert.equal(s0Dependency.kind, null);
  assert.equal(s0Dependency.optional, false);
  assert.equal(s0Dependency.uses_default_features, true);

  const offenders = [];
  let aliasImportCount = 0;
  for (const file of [
    libPath,
    slotsModule,
    propsModule,
    vIfModule,
    vForModule,
    contextModule,
    componentBindingModule,
    childrenModule,
    emitModule,
    expressionModule,
    generateModule,
    nodeModule,
    patchFlagModule,
    patchFlagStaticLiteralModule,
    rootModule,
    runtimeHelpersModule,
    laneOptionsModule,
    laneStructuralKeysModule,
    laneContextModule,
    laneModule,
    laneElementModule,
    laneExtensionsModule,
    lanePatternedTemplateModule,
    laneStructuralModule,
    laneTraverseModule,
    sourceMapModule,
    helpersModule,
    ...rustFiles(slotsRoot),
    ...rustFiles(propsRoot),
    ...rustFiles(vIfRoot),
    ...rustFiles(vForRoot),
    ...rustFiles(contextRoot),
    ...rustFiles(elementRoot),
    ...rustFiles(expressionRoot),
    ...rustFiles(generateRoot),
    ...rustFiles(helpersRoot),
    stepsElementModule,
    path.join(repoRoot, "compiler/legacy/atelier_core/src/steps/expression.rs"),
    ...rustFiles(path.join(repoRoot, "compiler/legacy/atelier_core/src/steps/expression")),
    ...rustFiles(laneElementRoot),
    ...rustFiles(testRoot),
    benchPath,
  ]) {
    const source = fs.readFileSync(file, "utf8");
    if (/\bvize_carton::|use vize_carton\b/u.test(source)) {
      offenders.push(path.relative(repoRoot, file));
    }
    if (/\bvize_shared_lib::|use vize_shared_lib\b/u.test(source)) {
      aliasImportCount += 1;
    }
  }

  assert.deepEqual(offenders, []);
  assert.ok(aliasImportCount > 0, "migrated codegen slices should use vize_shared_lib");
});
