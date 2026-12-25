import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  assertInstalledPackage,
  assertNoWorkspaceProtocols,
  assertPublishEntrypointsExist,
  isCompatibleWithCurrentRunner,
  isPlatformSpecific,
  readPackageJson,
  type PackageInfo,
} from "./manifest.ts";
import { isFile, runCommand, writeJsonPretty } from "./process.ts";
import { preparePublishManifest } from "./prepare.ts";
import {
  assertNativeContentMapperLaunch,
  assertPackedMapperExecutable,
} from "./content-mapper-launch.ts";
import {
  RUNTIME_PEER_DEPENDENCIES,
  bunRuntimePeerDependencies,
  runInstalledContentMapperChecks,
  runRuntimeChecks,
} from "./runtime.ts";

interface Options {
  bunRuntimeChecks: boolean;
  contentMapperChecks: boolean;
  contentMapperLaunchChecks: boolean;
  keepTemp: boolean;
  packageDirs: string[];
  prepareManifests: boolean;
  runtimeChecks: boolean;
}
function parseArgs(argv: readonly string[]): Options {
  const options: Options = {
    bunRuntimeChecks: false,
    contentMapperChecks: false,
    contentMapperLaunchChecks: false,
    keepTemp: false,
    packageDirs: [],
    prepareManifests: false,
    runtimeChecks: false,
  };
  for (const arg of argv) {
    switch (arg) {
      case "--bun-runtime-checks":
        options.bunRuntimeChecks = true;
        break;
      case "--content-mapper-checks":
        options.contentMapperChecks = true;
        break;
      case "--content-mapper-launch-checks":
        options.contentMapperLaunchChecks = true;
        break;
      case "--keep-temp":
        options.keepTemp = true;
        break;
      case "--prepare-manifests":
        options.prepareManifests = true;
        break;
      case "--runtime-checks":
        options.runtimeChecks = true;
        break;
      default:
        if (arg.startsWith("--")) throw new Error(`Unknown argument: ${arg}`);
        try {
          options.packageDirs.push(fs.realpathSync.native(arg));
        } catch {
          options.packageDirs.push(arg);
        }
    }
  }
  if (!options.packageDirs.length)
    throw new Error(
      "Usage: node .x/commands/release/npm/smoke-release-install.ts [--prepare-manifests] [--runtime-checks] [--bun-runtime-checks] [--content-mapper-checks] [--content-mapper-launch-checks] [--keep-temp] <package-dir>...",
    );
  if (options.bunRuntimeChecks && !options.runtimeChecks)
    throw new Error("--bun-runtime-checks requires --runtime-checks for Node/Bun parity");
  return options;
}
function packPackage(directory: string, packs: string): string {
  const before = new Set(fs.readdirSync(packs));
  runCommand(
    process.env.NPM_BIN ?? "npm",
    ["pack", "--ignore-scripts", "--pack-destination", packs],
    directory,
  );
  const created = fs
    .readdirSync(packs)
    .sort()
    .filter((entry) => entry.endsWith(".tgz") && !before.has(entry));
  if (created.length !== 1) throw new Error(`expected exactly one tarball from ${directory}`);
  return fs.realpathSync.native(path.join(packs, created[0]));
}
function installPackedPackages(
  temporary: string,
  packages: readonly PackageInfo[],
  runtimePeers: boolean,
  packageManager: "bun" | "npm" = "npm",
  overridePackages: readonly PackageInfo[] = packages,
): string {
  const install = path.join(temporary, packageManager === "bun" ? "install-bun" : "install"),
    packed: Record<string, string> = {},
    dependencies: Record<string, string> = {};
  fs.mkdirSync(install, { recursive: true });
  for (const pkg of overridePackages) {
    const tarball =
      packageManager === "bun"
        ? `file:${path.relative(install, pkg.tarball).replaceAll(path.sep, "/")}`
        : `file:${pkg.tarball}`;
    packed[pkg.name] = tarball;
  }
  for (const pkg of packages) dependencies[pkg.name] = packed[pkg.name];
  if (runtimePeers)
    Object.assign(
      dependencies,
      packageManager === "bun" ? bunRuntimePeerDependencies() : RUNTIME_PEER_DEPENDENCIES,
    );
  writeJsonPretty(path.join(install, "package.json"), {
    name: "vize-release-install-smoke",
    private: true,
    dependencies,
    // Bun does not reuse a top-level file tarball to satisfy an exact
    // transitive version. Pin the entire unpublished release graph locally so
    // the pre-publish gate never consults the registry for its candidate.
    ...(packageManager === "bun" ? { overrides: packed } : {}),
  });
  if (packageManager === "bun")
    runCommand(process.env.BUN_BIN ?? "bun", ["install", "--ignore-scripts"], install);
  else
    runCommand(
      process.env.NPM_BIN ?? "npm",
      [
        "install",
        "--ignore-scripts",
        "--package-lock=false",
        "--no-audit",
        "--fund=false",
        "--legacy-peer-deps",
        "--include=optional",
      ],
      install,
    );
  for (const pkg of packages) assertInstalledPackage(path.join(install, "node_modules"), pkg);
  return install;
}
export function smokeReleaseInstall(argv: readonly string[]): number {
  const options = parseArgs(argv),
    // Bun names a package folder after the full path of its tarball, so this name
    // counts twice against the 260 characters Windows allows for an executable.
    temporary = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "vz-")));
  const packs = path.join(temporary, "packs");
  fs.mkdirSync(packs, { recursive: true });
  try {
    const packages: PackageInfo[] = [];
    for (const directory of options.packageDirs) {
      if (!isFile(path.join(directory, "package.json")))
        throw new Error(`${directory} does not contain package.json`);
      if (options.prepareManifests) preparePublishManifest(directory);
      const manifest = readPackageJson(directory);
      assertNoWorkspaceProtocols(directory, manifest);
      const compatible = isCompatibleWithCurrentRunner(manifest);
      if (!isPlatformSpecific(manifest)) assertPublishEntrypointsExist(directory, manifest);
      const tarball = packPackage(directory, packs);
      if (manifest.name === "vize" && isFile(path.join(directory, "bin/vize-content-mapper")))
        assertPackedMapperExecutable(tarball);
      packages.push({ compatible, name: manifest.name, version: manifest.version, tarball });
      console.log(`${compatible ? "install" : "pack-only"}: ${manifest.name}@${manifest.version}`);
    }
    const installable = packages.filter((pkg) => pkg.compatible);
    if (!installable.length) throw new Error("no package tarballs are compatible with this runner");
    const install = installPackedPackages(
      temporary,
      installable,
      options.runtimeChecks || options.contentMapperChecks,
    );
    if (options.runtimeChecks) runRuntimeChecks(install, installable, packages, temporary, "node");
    if (options.bunRuntimeChecks) {
      const bunInstall = installPackedPackages(temporary, installable, true, "bun", packages);
      // Compare the runtimes against one immutable dependency graph.  The
      // historical Node smoke intentionally installs the mapper-host beta,
      // while the product LSP owns its stable bundled provider.  Reusing the
      // Bun-created graph here keeps that independent coverage and prevents a
      // dependency-version difference from being misreported as a runtime
      // difference.
      const parityNodeObservations = runRuntimeChecks(
        bunInstall,
        installable,
        packages,
        temporary,
        "node",
        true,
        true,
      );
      const bunObservations = runRuntimeChecks(
        bunInstall,
        installable,
        packages,
        temporary,
        "bun",
        true,
        true,
      );
      if (!isDeepStrictEqual(bunObservations, parityNodeObservations))
        throw new Error(
          `Bun runtime behavior differs from Node\nNode: ${JSON.stringify(parityNodeObservations, null, 2)}\nBun: ${JSON.stringify(bunObservations, null, 2)}`,
        );
      console.log("runtime: Bun and Node diagnostics/generated output are identical");
    }
    if (options.contentMapperChecks) runInstalledContentMapperChecks(install);
    if (options.contentMapperLaunchChecks) assertNativeContentMapperLaunch(install, temporary);
    console.log(`smoked ${installable.length}/${packages.length} package tarballs`);
    return 0;
  } finally {
    if (options.keepTemp) console.log(`kept ${temporary}`);
    else
      try {
        fs.rmSync(temporary, { recursive: true, force: true });
      } catch {
        /* Temporary cleanup is best effort. */
      }
  }
}
