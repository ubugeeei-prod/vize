/** Adapt Vite+'s selected managed environment to the canonical physical PNPM provider. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Admit only the installed managed PNPM selected by this workspace's exact pin.
 *
 * `vp env current --json` selects the project's manager and reports a launcher.
 * A concrete `pnpm` scope instead allows independent shim/session overrides.
 * Vite+ 1.8 stores PNPM 12's native lifecycle executable beside the launcher as
 * pnpm.native (pnpm.native.exe on Windows).
 * The caller must still apply resolvePnpmPackProvider's image/version/hash checks.
 */
export function viteManagedPnpmImage(workspace: string, environment: unknown): string {
  const root = realpathSync(workspace);
  const manifestFile = join(root, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.ok(object(manifest) && typeof manifest.packageManager === "string");
  const pin = /^pnpm@(\d+\.\d+\.\d+)$/u.exec(manifest.packageManager);
  assert.ok(
    pin && Number(pin[1]!.split(".")[0]) >= 12,
    "Managed native PNPM requires an exact version >=12",
  );
  assert.ok(object(environment) && object(environment.package_manager));
  const manager = environment.package_manager;
  assert.equal(manager.name, "pnpm");
  assert.equal(manager.version, pin[1]);
  assert.equal(manager.source, "packageManager");
  assert.equal(manager.installed, true, "The managed provider must already be installed");
  assert.equal(manager.mode, "managed");
  assert.ok(typeof manager.source_path === "string" && isAbsolute(manager.source_path));
  assert.equal(realpathSync(manager.source_path), manifestFile);
  assert.ok(typeof manager.project_root === "string" && isAbsolute(manager.project_root));
  assert.equal(realpathSync(manager.project_root), root);
  assert.ok(object(manager.bin_paths) && typeof manager.bin_paths.pnpm === "string");
  const launcher = manager.bin_paths.pnpm;
  assert.ok(isAbsolute(launcher));
  assert.ok(
    (process.platform === "win32" ? ["pnpm.exe", "pnpm.cmd"] : ["pnpm"]).includes(
      basename(launcher),
    ),
    "The environment must report PNPM's managed launcher",
  );
  assert.ok(lstatSync(launcher).isFile(), "The reported managed launcher must be a regular file");
  const directory = realpathSync(dirname(launcher));
  const image = join(directory, process.platform === "win32" ? "pnpm.native.exe" : "pnpm.native");
  assert.ok(lstatSync(image).isFile(), "The selected native PNPM image must be a regular file");
  assert.equal(realpathSync(image), image, "The selected native PNPM image must be physical");
  return image;
}
