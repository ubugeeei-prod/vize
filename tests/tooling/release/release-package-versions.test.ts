import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const releasePackageJsonPaths = [
  "builders/babel/package.json",
  "builders/rspack/package.json",
  "builders/unplugin/package.json",
  "builders/vite/package.json",
  "gallery/adapters/vite-plugin/package.json",
  "cli/npm/vize/package.json",
  "tui/fresco/package.json",
  "tui/native/package.json",
  "gallery/adapters/nuxt/package.json",
  "linter/adapters/nuxt-lint-config/package.json",
  "builders/nuxt/package.json",
  "gallery/mcp/package.json",
  "ffi/node/package.json",
  "linter/adapters/oxlint/package.json",
  "shared/i18n/locale-ja/package.json",
  "shared/i18n/locale-zh/package.json",
  "linter/plugin-sdk/package.json",
  "ffi/wasm/package.json",
];

function readRepoFile(filePath: string): string {
  return fs.readFileSync(path.join(root, filePath), "utf-8");
}

function workspaceVersion(): string {
  const version = readRepoFile("Cargo.toml").match(/^version = "(.+)"$/m)?.[1];
  assert.ok(version, "workspace version");
  return version;
}

test("release package manifests stay aligned with the workspace version", () => {
  const version = workspaceVersion();
  const failures: string[] = [];

  for (const packageJsonPath of releasePackageJsonPaths) {
    const packageJson = JSON.parse(readRepoFile(packageJsonPath)) as {
      name?: string;
      version?: string;
    };
    if (packageJson.version !== version) {
      failures.push(
        `${packageJson.name ?? packageJsonPath}: version ${packageJson.version ?? "<missing>"} does not match ${version}`,
      );
    }
  }

  assert.deepEqual(failures, []);
});
