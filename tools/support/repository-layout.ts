// Where the repository keeps its sources. Tools ask here instead of spelling
// the folders themselves, so moving a package changes this file only.

import fs from "node:fs";
import path from "node:path";

/** Folders that hold Rust packages, at any depth. */
export const rustRoots: readonly string[] = ["crates", "davinci"];

/** Folders that hold published JavaScript packages, at any depth. */
export const javascriptRoots: readonly string[] = ["npm"];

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
    found.push({ name: name ?? path.basename(directory), directory });
    return;
  }
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true }))
    if (entry.isDirectory() && !skipped.has(entry.name) && !entry.name.startsWith("."))
      collect(root, `${directory}/${entry.name}`, found);
}

/** Whether a folder is the root of a checkout of this repository. */
export function isRepositoryRoot(directory: string): boolean {
  return (
    fs.existsSync(path.join(directory, "pnpm-workspace.yaml")) &&
    javascriptRoots.every((root) => fs.existsSync(path.join(directory, root)))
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
