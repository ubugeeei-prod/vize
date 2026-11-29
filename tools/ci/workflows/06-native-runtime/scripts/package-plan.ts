import assert from "node:assert/strict";
import path from "node:path";
import { readPackageJson } from "../../../../support/release/smoke_release_install/manifest.ts";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../../../../../", import.meta.url));

/** The complete workspace runtime closure is built and packed from this source. */
export const sourcePackages = [
  { directory: "native", id: "native" },
  { directory: "cli", id: "cli" },
  { directory: "builder/unplugin", id: "unplugin" },
  { directory: "marquette", id: "marquette" },
  { directory: "builder/vite", id: "plugin" },
  { directory: "native-runtime", id: "runtime" },
] as const;
export const installedVitePlusVersion = "0.2.9";

interface Package {
  readonly name: string;
  readonly version: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

/** A newly added workspace dependency cannot silently resolve an old registry product. */
export function assertClosedWorkspaceDependencies(packages: readonly Package[]): void {
  const names = new Set(packages.map((item) => item.name));
  assert.equal(names.size, packages.length, "one source package for each installed identity");
  for (const item of packages)
    for (const field of ["dependencies", "optionalDependencies"] as const)
      for (const [name, range] of Object.entries(item[field] ?? {}))
        if (range.startsWith("workspace:"))
          assert(names.has(name), `source product required for ${item.name} ${field}.${name}`);
}

export function workspaceProductVersions(): Map<string, string> {
  const packages = sourcePackages.map(
    ({ directory }) => readPackageJson(path.join(repository, "npm", directory)) as Package,
  );
  assertClosedWorkspaceDependencies(packages);
  return new Map(packages.map((item) => [item.name, item.version]));
}
