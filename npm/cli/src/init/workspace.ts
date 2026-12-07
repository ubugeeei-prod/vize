import fs from "node:fs";
import path from "node:path";

import { parseJsonc } from "./jsonc.js";

/** Turborepo root config names; `turbo.jsonc` needs Turborepo 2.5 or later. */
export const TURBO_CONFIG_FILES = ["turbo.json", "turbo.jsonc"] as const;

export interface WorkspaceLayout {
  /** The package root itself declares a workspace or a root `turbo.json`. */
  readonly isWorkspaceRoot: boolean;
  /**
   * Nearest directory at or above the package that declares a workspace, or
   * null for a single-package project.
   */
  readonly workspaceRoot: string | null;
  /** Absolute path of the root `turbo.json`/`turbo.jsonc`, or null. */
  readonly turboConfig: string | null;
  /** Absolute path of the repository root (the directory holding `.git`), or null. */
  readonly repositoryRoot: string | null;
}

/**
 * Finds the workspace and Turborepo root a package belongs to.
 *
 * The search walks up from the package and stops at the first directory that
 * declares a workspace or holds `.git`: a `turbo.json` above that belongs to
 * another project. A package-level `turbo.json` (one with `extends`) is
 * skipped, because tasks belong in the root config it extends.
 */
export function detectWorkspace(root: string): WorkspaceLayout {
  let workspaceRoot: string | null = null;
  let turboConfig: string | null = null;
  let repositoryRoot: string | null = null;
  let directory = path.resolve(root);
  for (;;) {
    turboConfig ??= rootTurboConfig(directory);
    const declares = declaresWorkspace(directory);
    if (declares) {
      workspaceRoot = directory;
    }
    if (fs.existsSync(path.join(directory, ".git"))) {
      repositoryRoot = directory;
      break;
    }
    const parent = path.dirname(directory);
    if (declares || parent === directory) {
      break;
    }
    directory = parent;
  }
  repositoryRoot ??= findRepositoryRoot(directory);
  return {
    isWorkspaceRoot: workspaceRoot === path.resolve(root),
    workspaceRoot,
    turboConfig,
    repositoryRoot,
  };
}

function findRepositoryRoot(from: string): string | null {
  let directory = from;
  for (;;) {
    if (fs.existsSync(path.join(directory, ".git"))) {
      return directory;
    }
    const parent = path.dirname(directory);
    if (parent === directory) {
      return null;
    }
    directory = parent;
  }
}

function declaresWorkspace(directory: string): boolean {
  if (declaresPnpmPackages(directory)) {
    return true;
  }
  if (rootTurboConfig(directory) !== null) {
    return true;
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8"));
  } catch {
    return false;
  }
  const workspaces = (manifest as { workspaces?: unknown } | null)?.workspaces;
  if (Array.isArray(workspaces)) {
    return workspaces.length > 0;
  }
  const packages = (workspaces as { packages?: unknown } | null | undefined)?.packages;
  return Array.isArray(packages) && packages.length > 0;
}

/**
 * pnpm also writes `pnpm-workspace.yaml` for settings alone (built
 * dependencies, overrides), so only a non-empty `packages` list declares one.
 */
function declaresPnpmPackages(directory: string): boolean {
  let source: string;
  try {
    source = fs.readFileSync(path.join(directory, "pnpm-workspace.yaml"), "utf8");
  } catch {
    return false;
  }
  const lines = source.split(/\r?\n/u);
  const start = lines.findIndex((line) => /^packages\s*:/u.test(line));
  if (start === -1) {
    return false;
  }
  const inline = lines[start]!.replace(/^packages\s*:/u, "")
    .replace(/#.*$/u, "")
    .trim();
  if (inline !== "") {
    return /^\[\s*[^\s\]]/u.test(inline);
  }
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/u.test(line)) {
      continue;
    }
    return /^\s+-\s*\S/u.test(line);
  }
  return false;
}

function rootTurboConfig(directory: string): string | null {
  for (const name of TURBO_CONFIG_FILES) {
    const filename = path.join(directory, name);
    let source: string;
    try {
      source = fs.readFileSync(filename, "utf8");
    } catch {
      continue;
    }
    // Package configurations extend the root one (`"extends": ["//"]`).
    const parsed = parseJsonc(source) as { extends?: unknown } | null | undefined;
    const extendsRoot = Array.isArray(parsed?.extends);
    if (!extendsRoot) {
      return filename;
    }
  }
  return null;
}

const VUE_SOURCE_DIRECTORIES = ["src", "app", "pages", "components", "layouts"] as const;
const VUE_SCAN_LIMIT = 2000;

/**
 * Whether the directory holds Vue sources of its own: a root `.vue` file or one
 * under the usual app folders. Bounded, so a huge workspace root cannot stall
 * detection; `node_modules` and dot directories are never entered.
 */
export function hasVueSources(root: string): boolean {
  let budget = VUE_SCAN_LIMIT;
  if (listDirectory(root).some((entry) => entry.isFile() && entry.name.endsWith(".vue"))) {
    return true;
  }
  const pending = VUE_SOURCE_DIRECTORIES.map((name) => path.join(root, name));
  while (pending.length > 0 && budget > 0) {
    const directory = pending.pop()!;
    for (const entry of listDirectory(directory)) {
      budget -= 1;
      if (entry.isFile() && entry.name.endsWith(".vue")) {
        return true;
      }
      if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
        pending.push(path.join(directory, entry.name));
      }
    }
  }
  return false;
}

function listDirectory(directory: string): fs.Dirent[] {
  try {
    return fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}
