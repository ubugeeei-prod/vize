import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseToml } from "@iarna/toml";
import { withoutHostRuntimeReferences } from "./davinci-host-imports.ts";
import { readMetadata as readCargoMetadata } from "../../../.x/support/compat/next/level-dependencies.ts";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export type Dependency = {
  name: string;
  features: string[];
  rename: string | null;
  kind: "dev" | "build" | null;
  optional: boolean;
  target?: string | null;
  req: string;
};

export type Package = {
  name: string;
  dependencies: Dependency[];
  features: Record<string, string[]>;
  manifest_path: string;
  publish: string[] | null;
  version: string;
};

export type Metadata = { packages: Package[] };

export const metadata = readMetadata();

export function readMetadata(): Metadata {
  return readCargoMetadata(repoRoot) as Metadata;
}

export function workspacePackage(metadata: Metadata, name: string): Package {
  const found = metadata.packages.find((pkg) => pkg.name === name);
  assert.ok(found, `workspace package ${name} must exist`);
  return found;
}

export function dependency(
  metadata: Metadata,
  packageName: string,
  dependencyName: string,
  kind: Dependency["kind"],
): Dependency {
  const found = workspacePackage(metadata, packageName).dependencies.find(
    (dependency) => dependency.kind === kind && dependency.name === dependencyName,
  );
  assert.ok(found, `${packageName} must declare ${kind ?? "normal"} dependency ${dependencyName}`);
  return found;
}

export function readRepoFile(...segments: string[]): string {
  return fs.readFileSync(path.join(repoRoot, ...segments), "utf8");
}

export function workspaceDependencyDeclaration(name: string): {
  path: string;
  version: string;
} {
  const manifest = parseToml(readRepoFile("Cargo.toml")) as {
    workspace?: { dependencies?: Record<string, unknown> };
  };
  const declaration = manifest.workspace?.dependencies?.[name];
  assert.ok(
    declaration !== null && typeof declaration === "object" && !Array.isArray(declaration),
    `workspace dependency ${name} must be a table`,
  );

  const { path: dependencyPath, version } = declaration as Record<string, unknown>;
  assert.ok(typeof dependencyPath === "string", `${name} must declare a path`);
  assert.ok(typeof version === "string", `${name} must declare a version`);
  return { path: dependencyPath, version };
}

export function* walkRustFiles(directory: string): Generator<string> {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* walkRustFiles(fullPath);
    } else if (entry.isFile() && entry.name.endsWith(".rs")) {
      yield fullPath;
    }
  }
}

export function s2DomWitnessFiles(): string[] {
  const testDir = path.join(repoRoot, "compiler", "template", "vdom", "tests");
  const witnesses = fs
    .readdirSync(testDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^l2_.*\.rs$/u.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  assert.ok(
    witnesses.length >= 20,
    `expected broad L2 DOM witness coverage, found only ${witnesses.length} files`,
  );
  return [...witnesses, path.join("support", "mod.rs")];
}

export function assertL0AliasConsumer(options: {
  packageName: string;
  label: string;
  directory: string;
  filter?: (fullPath: string) => boolean;
  hostRuntime?: boolean;
}) {
  const { packageName, label, directory, filter = () => true, hostRuntime = false } = options;
  const dependencies = workspacePackage(metadata, packageName).dependencies;
  assert.ok(
    dependencies.some(
      (dependency) =>
        dependency.kind === null &&
        dependency.name === "vize_shared_lib" &&
        dependency.rename === null,
    ),
    `${packageName} must import L0 storage through vize_shared_lib`,
  );
  if (hostRuntime) {
    assert.ok(
      dependencies.some(
        (dependency) => dependency.kind === null && dependency.name === "vize_carton",
      ),
      `${packageName} must declare its legacy host runtime owner`,
    );
  } else {
    assert.ok(
      dependencies.every((dependency) => dependency.name !== "vize_carton"),
      `${packageName} must not depend on vize_carton directly`,
    );
  }

  const offenders = [];
  let aliasImports = 0;
  for (const fullPath of walkRustFiles(directory)) {
    if (!filter(fullPath)) continue;
    const source = fs.readFileSync(fullPath, "utf8");
    const storageSource = hostRuntime
      ? withoutHostRuntimeReferences(source, path.relative(repoRoot, fullPath))
      : source;
    if (/\bvize_carton::|use vize_carton\b/u.test(storageSource)) {
      offenders.push(path.relative(repoRoot, fullPath));
    }
    if (/\bvize_shared_lib::|use vize_shared_lib\b/u.test(source)) {
      aliasImports += 1;
    }
  }

  assert.ok(aliasImports > 0, `${label} should use the vize_shared_lib alias`);
  assert.deepEqual(offenders, []);
}
