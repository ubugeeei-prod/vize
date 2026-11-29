import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertClosedWorkspaceDependencies,
  installedVitePlusVersion,
  sourcePackages,
  workspaceProductVersions,
} from "../../tools/ci/workflows/06-native-runtime/scripts/package-plan.ts";
import {
  normalizeDependencySections,
  parseCatalogVersions,
} from "../../tools/support/release/prepare_npm_publish_manifest/main.ts";
import { parseJson } from "../../tools/support/release/ordered_json.ts";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const catalogs = parseCatalogVersions(read("pnpm-workspace.yaml"));

void test("the actual plugin dependency closure normalizes every packed product and refuses the original missing providers", () => {
  const versions = workspaceProductVersions();
  for (const { directory } of sourcePackages) {
    const source = parseJson(read(`npm/${directory}/package.json`));
    assert(source);
    assert.deepEqual(
      normalizeDependencySections(source, versions, catalogs, versions.get("@vizejs/native")!),
      [],
    );
  }
  const incomplete = new Map(versions);
  incomplete.delete("vize");
  incomplete.delete("@vizejs/unplugin");
  const plugin = parseJson(read("npm/builder/vite/package.json"));
  assert(plugin);
  assert.deepEqual(
    normalizeDependencySections(plugin, incomplete, catalogs, versions.get("@vizejs/native")!),
    [
      "Missing workspace version for @vizejs/unplugin referenced from dependencies",
      "Missing workspace version for vize referenced from dependencies",
    ],
  );
});

void test("the workspace closure refuses missing required or optional products and duplicate package identities", () => {
  const packages = sourcePackages.map(
    ({ directory }) =>
      JSON.parse(read(`npm/${directory}/package.json`)) as {
        name: string;
        version: string;
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      },
  );
  assertClosedWorkspaceDependencies(packages);
  for (const name of ["vize", "@vizejs/unplugin", "@vizejs/native", "@vizejs/marquette"])
    assert.throws(() =>
      assertClosedWorkspaceDependencies(packages.filter((item) => item.name !== name)),
    );
  for (const field of ["dependencies", "optionalDependencies"] as const)
    assert.throws(() =>
      assertClosedWorkspaceDependencies([
        ...packages,
        {
          name: "unowned-consumer",
          version: "0.0.0",
          [field]: { "@vizejs/unknown": "workspace:*" },
        },
      ]),
    );
  assert.throws(() => assertClosedWorkspaceDependencies([...packages, packages[0]!]));
});

void test("the installed Vite+ version is also the SDK development version and declared public minimum", () => {
  const sdk = JSON.parse(read("npm/native-runtime/package.json")) as {
    devDependencies: Record<string, string>;
    peerDependencies: Record<string, string>;
  };
  assert.equal(sdk.devDependencies["vite-plus"], installedVitePlusVersion);
  assert.equal(sdk.peerDependencies["vite-plus"], `>=${installedVitePlusVersion}`);
});
