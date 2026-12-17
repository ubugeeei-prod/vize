import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { npmxPrerequisiteTasks } from "./nuxt-check-prerequisites.ts";
import type { PreparedLintFixture } from "./lint-fixture-dependencies.ts";

/** Run only the authored app prerequisites; the full postinstall also rewrites source. */
export function prepareNpmxAppCheck(
  fixture: Pick<PreparedLintFixture, "root" | "runProject" | "verify">,
) {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(fixture.root, "package.json"), "utf8"));
  for (const task of npmxPrerequisiteTasks(scripts?.postinstall)) {
    fixture.runProject(["vp", "run", "--no-cache", task], 120_000);
    fixture.verify();
  }
  fixture.runProject(["nuxt", "prepare"], 180_000);
  fixture.verify();
  assert.ok(fs.statSync(path.join(fixture.root, ".nuxt", "tsconfig.app.json")).isFile());
}

/** pnpm installs importer-specific dependencies in each workspace member. */
export function attachNpmxWorkspaceDependencies(root: string, installRoot: string) {
  const members = ["cli", "docs"];
  for (const member of members) {
    const link = path.join(root, member, "node_modules");
    const target = fs.realpathSync(path.join(installRoot, member, "node_modules"));
    assert.ok(fs.statSync(target).isDirectory());
    // The authenticated worktree is freshly exported; never overwrite an existing path.
    fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
  }
  return () => {
    for (const member of members) {
      assert.equal(
        fs.realpathSync(path.join(root, member, "node_modules")),
        fs.realpathSync(path.join(installRoot, member, "node_modules")),
      );
    }
  };
}
