import { joinPath, moonTrim, readFileToString, replaceFirst } from "../command_runtime.ts";
import { javascriptPackageDirectories } from "../../repository-layout.ts";
import { extensionVersion } from "../extension-version.ts";
import { isGitIgnored } from "./versions.ts";

/** Replaces the first package.json `"version"` field that matches the current release. */
export function replacePackageJsonVersion(
  content: string,
  currentVersion: string,
  newVersion: string,
): string {
  const updated: string[] = [];
  let replaced = false;
  for (const line of content.split("\n")) {
    if (!replaced && moonTrim(line).startsWith('"version"') && line.includes(currentVersion)) {
      updated.push(replaceFirst(line, currentVersion, newVersion));
      replaced = true;
      continue;
    }
    updated.push(line);
  }
  return updated.join("\n");
}

/**
 * Stamps an editor extension manifest. A prerelease needs three fields: the
 * numeric version the Marketplace takes, the release it belongs to, and the
 * `vsce` option that packages every VSIX for the pre-release channel.
 */
export function replaceExtensionManifestVersion(
  content: string,
  currentVersion: string,
  newVersion: string,
): string {
  const version = extensionVersion(newVersion);
  const stamped = replacePackageJsonVersion(content, currentVersion, version);
  if (stamped === content || version === newVersion) return stamped;
  return stamped.replace(
    /^( *)"version"/mu,
    `$1"releaseVersion": "${newVersion}",\n$1"vsce": { "preRelease": true },\n$1"version"`,
  );
}

/**
 * Every npm package the release stamps. The preflight verifies all tracked
 * non-private manifests, so any package this scan misses fails the release
 * before publication; ignored build output and private packages stay out.
 */
export async function releasePackageDirs(): Promise<string[]> {
  const packageDirs: string[] = [];
  for (const packageDir of javascriptPackageDirectories(".")) {
    const packageJsonPath = joinPath(packageDir, "package.json");
    if (await isGitIgnored(packageJsonPath)) continue;
    const content = readFileToString(packageJsonPath);
    if (content === null || content.includes('"private": true')) continue;
    packageDirs.push(packageDir);
  }
  return packageDirs;
}

/** Extension manifests for the VS Code Marketplace, which takes no semver prerelease. */
export const extensionManifestPaths: readonly string[] = [
  "language_tools/editors/vscode/package.json",
  "gallery/adapters/vscode-art/package.json",
];

/** The manifests of every npm package and editor extension that ships with the workspace version. */
export async function releasePackageJsonPaths(): Promise<string[]> {
  const paths = [...extensionManifestPaths];
  for (const packageDir of await releasePackageDirs()) {
    paths.push(joinPath(packageDir, "package.json"));
  }
  return paths;
}

/**
 * Replaces the first TOML `version = "..."` line in a file.
 * This is used for the Zed extension manifests where a full TOML parser would
 * be overkill for the repository's simple version synchronization needs.
 */
export function replaceFirstVersionLine(
  content: string,
  currentVersion: string,
  newVersion: string,
): string {
  const updated: string[] = [];
  let replaced = false;
  for (const line of content.split("\n")) {
    if (!replaced) {
      const trimmed = moonTrim(line);
      if (
        trimmed.startsWith('version = "') &&
        trimmed.endsWith('"') &&
        line.includes(currentVersion)
      ) {
        updated.push(replaceFirst(line, currentVersion, newVersion));
        replaced = true;
        continue;
      }
    }
    updated.push(line);
  }
  return updated.join("\n");
}
