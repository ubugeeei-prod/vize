// Workspace crate discovery. Directory iteration is sorted so the generated
// artifact stays byte-stable across filesystems.

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { rustPackages } from "../../../repository-layout.ts";
import { repoRoot } from "./paths.ts";

export interface Crate {
  name: string;
  srcDir: string;
}

export function discoverCrates(): Crate[] {
  return rustPackages(repoRoot)
    .map(({ name, directory }) => ({ name, srcDir: path.join(repoRoot, directory, "src") }))
    .filter(({ srcDir }) => existsSync(srcDir))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function walkRustFiles(dir: string): string[] {
  const files: string[] = [];
  const visit = (d: string): void => {
    for (const dirent of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    )) {
      const full = path.join(d, dirent.name);
      if (dirent.isDirectory()) visit(full);
      else if (dirent.isFile() && dirent.name.endsWith(".rs")) files.push(full);
    }
  };
  visit(dir);
  return files;
}
