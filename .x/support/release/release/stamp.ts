// Stamps one release version into every versioned manifest of a checkout.
// The Release workflow commits the result only onto its tag, never onto main.
import { println, writeStderr } from "../command_io.ts";
import { extensionVersion } from "../extension-version.ts";
import { pathExists, readFileToString, tryWriteStringToFile } from "../command_runtime.ts";
import {
  extensionManifestPaths,
  releasePackageJsonPaths,
  replaceExtensionManifestVersion,
  replaceFirstVersionLine,
  replacePackageJsonVersion,
} from "./preparation.ts";
import { releaseReadmePaths, replaceReadmeVersionReferences } from "./readmes.ts";
import { isReleaseVersion, updateWorkspaceManifestVersions } from "./versions.ts";

/** Lockfile packages whose version is the workspace version. */
function isOwnedCrate(name: string): boolean {
  return (
    name === "vize" ||
    name.startsWith("vize_") ||
    name.startsWith("poc-") ||
    name === "davinci_harness" ||
    name === "davinci_test_support" ||
    name === "vize-zed-extension"
  );
}

/** Rewrites the `version` line of every owned `[[package]]` in a Cargo.lock. */
export function stampCargoLock(content: string, current: string, next: string): string {
  let packageName = "";
  return content
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === "[[package]]") packageName = "";
      if (trimmed.startsWith('name = "') && trimmed.endsWith('"')) {
        packageName = trimmed.slice('name = "'.length, -1);
      }
      return isOwnedCrate(packageName) && trimmed === `version = "${current}"`
        ? line.replace(current, next)
        : line;
    })
    .join("\n");
}

type Rewrite = (content: string, current: string, next: string) => string;

/** Files the stamp rewrites, each with the transform that owns its format. */
async function stampTargets(): Promise<Array<[string, Rewrite, boolean]>> {
  const targets: Array<[string, Rewrite, boolean]> = [
    ["Cargo.toml", updateWorkspaceManifestVersions, true],
    ["Cargo.lock", stampCargoLock, true],
    ["language_tools/editors/zed/Cargo.toml", replaceFirstVersionLine, false],
    ["language_tools/editors/zed/extension.toml", replaceFirstVersionLine, false],
    ["language_tools/editors/zed/Cargo.lock", stampCargoLock, false],
  ];
  for (const packageJson of await releasePackageJsonPaths()) {
    if (!pathExists(packageJson)) continue;
    const rewrite = extensionManifestPaths.includes(packageJson)
      ? replaceExtensionManifestVersion
      : replacePackageJsonVersion;
    targets.push([packageJson, rewrite, false]);
  }
  for (const readme of await releaseReadmePaths()) {
    targets.push([readme, replaceReadmeVersionReferences, false]);
  }
  return targets;
}

/**
 * Replaces `current` with `next` in the working tree. Required files must
 * change; the npm CLI manifest must end up at `next` as a final consistency check.
 */
export async function stampVersion(current: string, next: string): Promise<boolean> {
  if (!isReleaseVersion(next)) {
    writeStderr(`Invalid release target version: ${JSON.stringify(next)}\n`);
    return false;
  }
  try {
    extensionVersion(next);
  } catch (error) {
    writeStderr(`${String(error)}\n`);
    return false;
  }
  for (const [path, rewrite, required] of await stampTargets()) {
    const before = readFileToString(path);
    if (before === null) {
      if (!required) continue;
      writeStderr(`Failed to read ${path}\n`);
      return false;
    }
    const after = rewrite(before, current, next);
    if (after === before) {
      if (required) {
        writeStderr(`${path} does not contain version ${current}\n`);
        return false;
      }
      continue;
    }
    if (!tryWriteStringToFile(path, after)) {
      writeStderr(`Failed to write ${path}\n`);
      return false;
    }
    println(`  stamped ${path}`);
  }
  const cli = readFileToString("cli/npm/vize/package.json");
  if (cli === null || !cli.includes(`"version": "${next}"`)) {
    writeStderr(`cli/npm/vize/package.json was not stamped with ${next}\n`);
    return false;
  }
  return true;
}
