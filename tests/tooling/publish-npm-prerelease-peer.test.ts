import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { runReleaseCommand } from "./support/release-command.ts";

test("prepare_npm_publish_manifest lets a prerelease peer install with its own release", () => {
  const tempDir = mkdtempSync(path.join(tmpdir(), "release-prepare-peer-"));
  const repoDir = path.join(tempDir, "repo");
  const write = (directory: string, manifest: object) => {
    mkdirSync(path.join(repoDir, directory), { recursive: true });
    writeFileSync(path.join(repoDir, directory, "package.json"), JSON.stringify(manifest));
  };

  try {
    write("linter/adapters/oxlint", { name: "oxlint-plugin-vize", version: "1.0.0-alpha.1" });
    write("builders/nuxt", {
      name: "@vizejs/nuxt",
      version: "1.0.0-alpha.1",
      peerDependencies: { oxlint: "^1.64.0", "oxlint-plugin-vize": ">=0.474.0" },
    });
    writeFileSync(path.join(repoDir, "pnpm-workspace.yaml"), "packages:\n  - builders/*\n");

    const nuxtDir = path.join(repoDir, "builders/nuxt");
    const result = runReleaseCommand("prepare_npm_publish_manifest", [nuxtDir]);
    assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`.trim());
    const manifest = JSON.parse(readFileSync(path.join(nuxtDir, "package.json"), "utf8")) as {
      peerDependencies: Record<string, string>;
    };
    assert.deepEqual(manifest.peerDependencies, {
      oxlint: "^1.64.0",
      "oxlint-plugin-vize": ">=0.474.0 || >=1.0.0-alpha.1",
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
