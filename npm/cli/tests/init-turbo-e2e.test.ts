import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { test } from "vite-plus/test";

import { manifest, runInit, temporaryProject, write, writeManifest } from "./init-support.ts";

/**
 * Runs a real `turbo` against the `turbo.json` that `vize init` writes.
 *
 * The workspace has two packages: `b` imports a component from `a`. Their
 * `vize:lint` script is a stand-in that reads the sibling source and writes
 * `.vize/` session state, the two behaviors that decide whether Turbo's cache
 * is right for Vize: a sibling edit must invalidate `b` (the transit node), and
 * Vize's own state must not.
 */

const turbo = path.join(
  path.dirname(createRequire(import.meta.url).resolve("turbo/package.json")),
  "bin",
  "turbo",
);

const STAND_IN = `const fs = require("node:fs");
const path = require("node:path");
for (const file of process.argv.slice(2)) fs.readFileSync(file, "utf8");
fs.mkdirSync(".vize/session", { recursive: true });
fs.writeFileSync(path.join(".vize/session", "state.json"), String(Date.now()));
`;

interface DryTask {
  readonly taskId: string;
  readonly hash: string;
  readonly cache: { readonly status: string };
}

function workspace(): string {
  const root = temporaryProject("turbo-e2e");
  writeManifest(
    root,
    manifest({ name: "turbo-e2e", packageManager: "npm@10.9.0", workspaces: ["packages/*"] }),
  );
  write(
    root,
    "turbo.json",
    '{\n  "$schema": "https://turborepo.dev/schema.json",\n  "tasks": {}\n}\n',
  );
  write(root, "tsconfig.base.json", "{}\n");
  write(root, "lint-stand-in.cjs", STAND_IN);
  write(root, ".gitignore", "node_modules\n.turbo\n");
  for (const [name, dependencies, script] of [
    ["a", {}, "node ../../lint-stand-in.cjs src/Button.vue"],
    ["b", { a: "*" }, "node ../../lint-stand-in.cjs src/App.vue ../a/src/Button.vue"],
  ] as const) {
    const directory = path.join(root, "packages", name);
    writeManifest(directory, manifest({ name, dependencies, scripts: { "vize:lint": script } }));
    write(directory, "tsconfig.json", '{ "extends": "../../tsconfig.base.json" }\n');
  }
  write(root, "packages/a/src/Button.vue", "<template><button /></template>\n");
  write(
    root,
    "packages/b/src/App.vue",
    '<script setup lang="ts">\nimport Button from "a/src/Button.vue";\n</script>\n\n<template><Button /></template>\n',
  );
  // `a` is linked into `b` the way a package manager would.
  fs.mkdirSync(path.join(root, "packages/b/node_modules"), { recursive: true });
  fs.symlinkSync(
    path.join(root, "packages/a"),
    path.join(root, "packages/b/node_modules/a"),
    "junction",
  );
  git(root, ["init", "--quiet"]);
  git(root, ["add", "--all"]);
  git(root, [
    "-c",
    "user.name=vize",
    "-c",
    "user.email=vize@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  ]);
  return root;
}

function git(cwd: string, args: readonly string[]): void {
  execFileSync("git", [...args], { cwd, stdio: "ignore" });
}

function runTurbo(
  root: string,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): string {
  // The `turbo` bin is a Node launcher for the platform binary.
  return execFileSync(process.execPath, [turbo, "run", "vize:lint", "--env-mode=strict", ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      TURBO_TELEMETRY_DISABLED: "1",
      TURBO_NO_UPDATE_NOTIFIER: "1",
      DO_NOT_TRACK: "1",
      VIZE_CHECKERS: "",
      ...env,
    },
  });
}

function dryRun(root: string, env?: Readonly<Record<string, string>>): Map<string, DryTask> {
  const report = JSON.parse(runTurbo(root, ["--dry=json"], env)) as { tasks: DryTask[] };
  return new Map(
    report.tasks
      .filter((task) => task.taskId.endsWith("#vize:lint"))
      .map((task) => [task.taskId, task]),
  );
}

test(
  "turbo caches vize:lint, follows sibling edits, and ignores .vize state",
  { timeout: 120_000 },
  async () => {
    const root = workspace();
    try {
      const init = await runInit(path.join(root, "packages", "b"), [
        "--yes",
        "--no-lint",
        "--no-bundler",
        "--no-fmt",
        "--no-typecheck",
        "--no-editor",
        "--no-install",
        "--turbo",
      ]);
      assert.equal(
        init.plan?.features.find((feature) => feature.id === "turbo")?.outcome,
        "configured",
      );
      assert.equal(
        fs.readFileSync(path.join(root, ".gitignore"), "utf8"),
        "node_modules\n.turbo\n.vize/\n",
      );
      // Undo the ignore rule so the `!.vize/**` input exclusion is what is tested.
      write(root, ".gitignore", "node_modules\n.turbo\n");

      runTurbo(root, ["--output-logs=errors-only"]);
      assert.ok(fs.existsSync(path.join(root, "packages/b/.vize/session/state.json")));
      const cached = dryRun(root);
      assert.deepEqual(
        [...cached.values()].map((task) => [task.taskId, task.cache.status]),
        [
          ["a#vize:lint", "HIT"],
          ["b#vize:lint", "HIT"],
        ],
      );

      write(root, "packages/b/.vize/stale/old.json", "{}\n");
      assert.equal(dryRun(root).get("b#vize:lint")?.hash, cached.get("b#vize:lint")?.hash);

      const withChecker = dryRun(root, { VIZE_CHECKERS: "tsrs" });
      assert.notEqual(withChecker.get("b#vize:lint")?.hash, cached.get("b#vize:lint")?.hash);

      write(root, "tsconfig.base.json", '{ "compilerOptions": { "strict": true } }\n');
      const rootConfig = dryRun(root);
      assert.notEqual(rootConfig.get("b#vize:lint")?.hash, cached.get("b#vize:lint")?.hash);

      write(root, "packages/a/src/Button.vue", '<template><button type="button" /></template>\n');
      const sibling = dryRun(root);
      assert.notEqual(sibling.get("b#vize:lint")?.hash, rootConfig.get("b#vize:lint")?.hash);
      assert.equal(sibling.get("b#vize:lint")?.cache.status, "MISS");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
