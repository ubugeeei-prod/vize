import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// The pinned catalog refers to an expired pkg.pr.new tarball. The published
// Nuxt adapter needs Storybook ^10.6.0. Keep other catalog members intact.
export function replaceNpmxStorybookPreview(manifest: string, workspace: string): string {
  if (!workspace.includes("https://pkg.pr.new/@storybook-vue/nuxt@1021'")) return manifest;
  const { devDependencies } = JSON.parse(manifest);
  for (const [name, version] of [
    ["@storybook-vue/nuxt", "10.0.4"],
    ["storybook", "10.6.10"],
  ] as const) {
    if (devDependencies[name] === version) continue;
    assert.equal(devDependencies[name], "catalog:storybook");
    manifest = manifest.replace(`"${name}": "catalog:storybook"`, `"${name}": "${version}"`);
    assert.equal(JSON.parse(manifest).devDependencies[name], version);
  }
  return manifest;
}

export function patchNpmxPackageJson(packageJsonPath: string): void {
  const workspace = path.join(path.dirname(packageJsonPath), "pnpm-workspace.yaml");
  const manifest = replaceNpmxStorybookPreview(
    fs.readFileSync(packageJsonPath, "utf8"),
    fs.readFileSync(workspace, "utf8"),
  );
  const pkg = JSON.parse(manifest);
  pkg.dependencies ??= {};
  pkg.dependencies["@lunariajs/core"] = "0.1.1";
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, "\t") + "\n");
}
