import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { viteManagedPnpmImage } from "../../tools/support/compat/package-managers/vite-managed-pnpm.ts";

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "vize-managed-pnpm-refusal-"));
  const manifest = join(root, "package.json");
  writeFileSync(manifest, JSON.stringify({ packageManager: "pnpm@12.1.0" }));
  return {
    root,
    manifest,
    manager: {
      name: "pnpm",
      version: "12.1.0",
      source: "packageManager",
      source_path: manifest,
      project_root: root,
      bin_paths: { pnpm: join(root, process.platform === "win32" ? "pnpm.exe" : "pnpm") },
      installed: true,
      mode: "managed",
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

void test("uninstalled, foreign, unpinned and unmanaged environment selections fail closed", () => {
  const f = fixture();
  try {
    for (const environment of [null, [], {}, { package_manager: null }])
      assert.throws(() => viteManagedPnpmImage(f.root, environment));
    for (const patch of [
      { name: "npm" },
      { version: "12.0.0" },
      { source: "default" },
      { installed: false },
      { mode: "system" },
      { source_path: "package.json" },
      { source_path: join(f.root, "missing.json") },
      { project_root: "." },
      { project_root: tmpdir() },
      { bin_paths: {} },
      { bin_paths: { pnpm: "pnpm" } },
      { bin_paths: { pnpm: f.manifest } },
    ])
      assert.throws(() =>
        viteManagedPnpmImage(f.root, { package_manager: { ...f.manager, ...patch } }),
      );
    for (const packageManager of ["pnpm@^12.1.0", "pnpm@11.0.0", "npm@12.1.0"]) {
      writeFileSync(f.manifest, JSON.stringify({ packageManager }));
      assert.throws(() => viteManagedPnpmImage(f.root, { package_manager: f.manager }));
    }
  } finally {
    f.cleanup();
  }
});

void test("missing, linked and directory launchers or native images are refused before execution", () => {
  const f = fixture();
  try {
    const environment = { package_manager: f.manager };
    const launcher = f.manager.bin_paths.pnpm;
    assert.throws(() => viteManagedPnpmImage(f.root, environment));
    symlinkSync(f.manifest, launcher);
    assert.throws(() => viteManagedPnpmImage(f.root, environment), /regular file/u);
    rmSync(launcher);
    mkdirSync(launcher);
    assert.throws(() => viteManagedPnpmImage(f.root, environment), /regular file/u);
    rmSync(launcher, { recursive: true });
    // This file is metadata for refusal tests, never an executable or a native-image stand-in.
    writeFileSync(launcher, "not an executable\n");
    assert.throws(() => viteManagedPnpmImage(f.root, environment));
    const image = join(f.root, process.platform === "win32" ? "pnpm.native.exe" : "pnpm.native");
    symlinkSync(f.manifest, image);
    assert.throws(() => viteManagedPnpmImage(f.root, environment), /regular file/u);
    rmSync(image);
    mkdirSync(image);
    assert.throws(() => viteManagedPnpmImage(f.root, environment), /regular file/u);
  } finally {
    f.cleanup();
  }
});
