import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { assertOwnedProviderClean } from "./source-clean.ts";

test("actual Git directory ignore leaves the exact owned node_modules symlink untracked without weakening source guards", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-owned-provider-")));
  try {
    const source = path.join(root, "source"),
      modules = path.join(root, "provider/node_modules"),
      other = path.join(root, "other");
    mkdirSync(source);
    mkdirSync(modules, { recursive: true });
    mkdirSync(other);
    const git = (...args: string[]) => {
      const result = spawnSync("/usr/bin/git", args, { cwd: source, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    git("init", "--quiet");
    writeFileSync(path.join(source, ".gitignore"), "node_modules/\n");
    writeFileSync(path.join(source, "source.js"), "export const original = true;\n");
    git("add", ".gitignore", "source.js");
    git(
      "-c",
      "user.name=Source control test",
      "-c",
      "user.email=source-control@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    );
    const link = path.join(source, "node_modules");
    symlinkSync(modules, link);
    assert.equal(git("status", "--porcelain"), "?? node_modules\n");
    assertOwnedProviderClean(git("status", "--porcelain"), source, modules);
    assertOwnedProviderClean("", source, modules);
    writeFileSync(path.join(source, "extra.js"), "unowned");
    assert.throws(() => assertOwnedProviderClean(git("status", "--porcelain"), source, modules));
    rmSync(path.join(source, "extra.js"));
    writeFileSync(path.join(source, "source.js"), "changed");
    assert.throws(() => assertOwnedProviderClean(git("status", "--porcelain"), source, modules));
    git("checkout", "--", "source.js");
    renameSync(modules, modules + "-original");
    symlinkSync(other, modules);
    assert.throws(
      () => assertOwnedProviderClean("?? node_modules\n", source, modules),
      /canonical physical/,
    );
    unlinkSync(modules);
    renameSync(modules + "-original", modules);
    unlinkSync(link);
    symlinkSync(other, link);
    assert.throws(() => assertOwnedProviderClean("?? node_modules\n", source, modules));
    assert.throws(() => assertOwnedProviderClean("", source, modules));
    unlinkSync(link);
    mkdirSync(link);
    assert.throws(() => assertOwnedProviderClean("", source, modules));
    assert.throws(() => assertOwnedProviderClean("?? node_modules-other\n", source, modules));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
