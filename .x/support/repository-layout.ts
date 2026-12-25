// Where the repository keeps its sources. Tools ask here instead of spelling
// the folders themselves, so moving a package changes this file only.

import fs from "node:fs";
import path from "node:path";

/** Folders that hold Rust packages, at any depth. */
export const rustRoots: readonly string[] = [
  "shared/carton",
  "shared/corsa",
  "shared/i18n/core",
  "shared/incremental",
  "shared/lib",
  "shared/lib_derive",
  "compiler",
  "next",
  "semantic",
  "content_mapper/server",
  "content_mapper/typechecker",
  "typechecker/client",
  "typechecker/entry/cli",
  "typechecker/config",
  "typechecker/generator",
  "typechecker/input",
  "typechecker/projector",
  "typechecker/resolver",
  "typechecker/session",
  "typechecker/core",
  "linter/entry/cli",
  "linter/builtin_rules",
  "linter/core",
  "linter/rule",
  "formatter/entry/cli",
  "formatter/core",
  "language_tools/server",
  "gallery/core",
  "tui/core",
  "inspector/core",
  "inspector/doctor",
  "ffi/core",
  "cli/shared",
  "cli/vize",
];

/** Folders that hold published JavaScript packages, at any depth. */
export const javascriptRoots: readonly string[] = [
  "builders",
  "cli/npm",
  "compose",
  "ffi/native-host-fixture",
  "ffi/node",
  "ffi/wasm",
  "formatter/adapters/prettier",
  "gallery/mcp",
  "gallery/adapters/nuxt",
  "gallery/adapters/vite-plugin",
  "inspector/devtools",
  "linter/adapters/eslint",
  "linter/adapters/nuxt-lint-config",
  "linter/adapters/oxlint",
  "linter/plugin-sdk",
  "shared/i18n",
  "tui/create",
  "tui/fresco",
  "tui/native",
  "typechecker/adapters/typescript-plugin",
  "typechecker/adapters/volar",
  "ui",
];

/** Folders that hold product code of either language. */
export const productRoots: readonly string[] = [...new Set([...rustRoots, ...javascriptRoots])];

const under = (roots: readonly string[], file: string): boolean =>
  roots.some((root) => file.startsWith(`${root}/`));

/** Whether a repository path lies in a folder that holds Rust packages. */
export const inRustRoots = (file: string): boolean => under(rustRoots, file);

/** Whether a repository path lies in a folder that holds published JavaScript packages. */
export const inJavascriptRoots = (file: string): boolean => under(javascriptRoots, file);

/** Whether a repository path lies in a folder that holds product code. */
export const inProductRoots = (file: string): boolean => under(productRoots, file);

export interface RustPackage {
  readonly name: string;
  /** Repository path of the package folder, with forward slashes. */
  readonly directory: string;
}

const skipped = new Set(["node_modules", "target", "src", "tests", "benches", "dist"]);

function collect(root: string, directory: string, found: RustPackage[]): void {
  const absolute = path.join(root, directory);
  if (!fs.existsSync(absolute)) return;
  const manifest = path.join(absolute, "Cargo.toml");
  if (fs.existsSync(manifest)) {
    const name = /^\s*name\s*=\s*"([^"]+)"/mu.exec(fs.readFileSync(manifest, "utf8"))?.[1];
    // A folder that only lists workspace members has no package of its own.
    if (name !== undefined) found.push({ name, directory });
  }
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true }))
    if (entry.isDirectory() && !skipped.has(entry.name) && !entry.name.startsWith("."))
      collect(root, `${directory}/${entry.name}`, found);
}

/** Whether a folder is the root of a checkout of this repository. */
export function isRepositoryRoot(directory: string): boolean {
  return (
    fs.existsSync(path.join(directory, "pnpm-workspace.yaml")) &&
    javascriptRoots.some((root) => fs.existsSync(path.join(directory, root)))
  );
}

/**
 * Repository paths of the folders that directly hold a `package.json`, sorted.
 * A package's own subfolders, such as fixtures and platform packages, are not
 * searched.
 */
export function javascriptPackageDirectories(root: string): string[] {
  const found: string[] = [];
  const visit = (directory: string): void => {
    const absolute = path.join(root, directory);
    if (!fs.existsSync(absolute)) return;
    if (fs.existsSync(path.join(absolute, "package.json"))) {
      found.push(directory);
      return;
    }
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true }))
      if (entry.isDirectory() && !skipped.has(entry.name) && !entry.name.startsWith("."))
        visit(`${directory}/${entry.name}`);
  };
  for (const directory of javascriptRoots) visit(directory);
  return found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Every Rust package in the product folders of a checkout, sorted by name. */
export function rustPackages(root: string): RustPackage[] {
  const found: RustPackage[] = [];
  for (const directory of rustRoots) collect(root, directory, found);
  return found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The folder of one Rust package, or `undefined` when the checkout has none by that name. */
export function rustPackageDirectory(root: string, name: string): string | undefined {
  return rustPackages(root).find((entry) => entry.name === name)?.directory;
}

/**
 * Where a commit from before the role folders keeps `file`. Only for a reader
 * that opens a past commit or release: it knows the file by its present path.
 */
export function beforeRoleFolders(file: string): string {
  for (const [folder, before] of [
    [".x", "tools"],
    ["cli/npm/vize", "npm/cli"],
    ["ffi/node", "npm/native"],
  ] as const)
    if (file.startsWith(`${folder}/`)) return `${before}${file.slice(folder.length)}`;
  return file;
}
