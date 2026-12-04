/** Diagnostic-only custody of disposable caches, captured after the child exits. */
import assert from "node:assert/strict";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { sha256, writeJson } from "./pr-performance-observation-evidence.ts";

export function snapshotObservationCache(root: string, destination: string) {
  const distance = relative(root, destination);
  assert.ok(isAbsolute(distance) || distance === ".." || distance.startsWith(`..${sep}`));
  assert.ok(!existsSync(destination), "never replace a cache snapshot");
  mkdirSync(destination, { recursive: true });
  const files: { path: string; bytes: number; sha256: string }[] = [];
  const links: { path: string; target: string }[] = [];
  const other: { path: string; mode: number }[] = [];
  const walk = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const file = join(directory, name),
        info = lstatSync(file);
      const path = relative(root, file);
      if (info.isSymbolicLink()) links.push({ path, target: readlinkSync(file) });
      else if (info.isDirectory()) walk(file);
      else if (info.isFile()) {
        const digest = sha256(file);
        // Flat hash names survive the archive's dependency/cache directory exclusions.
        const target = join(destination, "blobs", digest);
        mkdirSync(join(target, ".."), { recursive: true });
        if (!existsSync(target)) copyFileSync(file, target);
        assert.equal(sha256(target), digest);
        files.push({ path, bytes: info.size, sha256: digest });
      } else other.push({ path, mode: info.mode });
    }
  };
  walk(root);
  const inventory = { root, files, links, other, symlinksTraversed: false };
  writeJson(join(destination, "manifest.json"), inventory);
  return inventory;
}
