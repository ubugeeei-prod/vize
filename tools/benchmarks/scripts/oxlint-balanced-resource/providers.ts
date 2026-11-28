import assert from "node:assert/strict";
import { readFileSync, readlinkSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { identifyFile } from "./invariants.ts";
import type { FileIdentity } from "./invariants.ts";

type InstalledEntry = FileIdentity | { readonly path: string; readonly linkTarget: string };
export function installed(directory: string): readonly InstalledEntry[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry): InstalledEntry => {
      const filename = path.join(entry.parentPath, entry.name);
      if (!entry.isSymbolicLink()) return identifyFile(filename);
      const physical = realpathSync(filename);
      assert.ok(
        physical.startsWith(realpathSync(directory) + path.sep),
        "provider symlink escapes its locked physical tree",
      );
      return { path: filename, linkTarget: readlinkSync(filename) };
    })
    .sort((a, b) => a.path.localeCompare(b.path, "en"));
}

export function validateLock(manifest: unknown, lockfile: unknown): void {
  assert.ok(manifest !== null && typeof manifest === "object");
  assert.ok(lockfile !== null && typeof lockfile === "object");
  const pkg = manifest as Record<string, unknown>;
  const lock = lockfile as Record<string, unknown>;
  assert.equal(lock.lockfileVersion, 3);
  assert.ok(lock.packages !== null && typeof lock.packages === "object");
  const packages = lock.packages as Record<string, Record<string, unknown>>;
  assert.ok(packages[""]);
  assert.deepEqual(packages[""].dependencies, pkg.dependencies);
  for (const [name, entry] of Object.entries(packages)) {
    if (name === "") continue;
    assert.ok(
      name.startsWith("node_modules/") && !name.split("/").includes(".."),
      "nonportable provider entry",
    );
    assert.notEqual(entry.link, true);
    assert.equal(typeof entry.version, "string");
    assert.ok(
      typeof entry.resolved === "string" &&
        entry.resolved.startsWith("https://registry.npmjs.org/"),
    );
    assert.ok(
      typeof entry.integrity === "string" && /^sha512-[A-Za-z0-9+/]+=*$/.test(entry.integrity),
    );
  }
}
export function validateProvider(directory: string): void {
  validateLock(
    JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8")) as unknown,
    JSON.parse(readFileSync(path.join(directory, "package-lock.json"), "utf8")) as unknown,
  );
}
