import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { npmPublicationPlan } from "../../.x/support/release/publish_npm_package_dirs/dependencies.ts";
import { repoRoot, runReleaseCommand } from "./support/release-command.ts";
import { javascriptRoots } from "../../.x/support/repository-layout.ts";

test("the actual prepared release catalog is acyclic and retains Vite/Nuxt prerequisites", () => {
  const root = mkdtempSync(join(tmpdir(), "npm-release-catalog-"));
  try {
    const files = execFileSync(
      "git",
      [
        "ls-files",
        "-z",
        ...javascriptRoots.map((directory) => `:(glob)${directory}/**/package.json`),
      ],
      {
        cwd: repoRoot,
        encoding: "utf8",
      },
    )
      .split("\0")
      .filter(Boolean);
    for (const file of [...files, "package.json", "pnpm-workspace.yaml"]) {
      const target = join(root, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(join(repoRoot, file)));
    }
    const workflow = readFileSync(join(repoRoot, ".github/workflows/release.yml"), "utf8");
    const directories = ["RELEASE_JS_PACKAGES", "RELEASE_LOCALE_PACKAGES"].flatMap((key) => {
      const value = new RegExp(`^  ${key}: (.+)$`, "mu").exec(workflow)?.[1];
      assert(value, key);
      return value.split(" ").map((directory) => join(root, directory));
    });
    for (const directory of directories) {
      const result = runReleaseCommand("prepare_npm_publish_manifest", [directory], {
        env: { VIZE_REPO_ROOT: root },
      });
      assert.equal(result.status, 0, result.stderr);
    }
    const plan = npmPublicationPlan(directories);
    const prerequisites = (name: string) => {
      const item = plan.find((item) => item.name === name);
      assert(item, name);
      return item.prerequisites.map((index) => plan[index]!.name).sort();
    };
    assert.equal(plan.length, 20);
    assert.deepEqual(prerequisites("@vizejs/vite-plugin"), ["@vizejs/unplugin", "vize"]);
    assert.deepEqual(prerequisites("@vizejs/nuxt"), [
      "@vizejs/nuxt-lint-config",
      "@vizejs/vite-plugin",
      "@vizejs/vite-plugin-musea",
      "vize",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
