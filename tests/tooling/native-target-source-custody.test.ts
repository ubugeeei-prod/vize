import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  admitCliChanges,
  cliSourceTransition,
  LAZY_NATIVE_BRANCH,
} from "../../tools/ci/workflows/06-native-target-discovery/scripts/source-contract.ts";

const repository = path.resolve(import.meta.dirname, "../..");
// Git's bytes avoid checkout line-ending conversions in this complete-source contract.
const candidate = execFileSync("git", ["show", "HEAD:npm/cli/src/cli.ts"], {
  cwd: repository,
  encoding: "utf8",
});
const initial = candidate.replace(LAZY_NATIVE_BRANCH, "");
assert.notEqual(initial, candidate);
assert.equal(initial.includes('args[0] === "native"'), false);

void test("the actual complete wrapper admits its initial addition and retained exact branch", () => {
  assert.equal(cliSourceTransition(candidate, initial), "addition");
  assert.equal(cliSourceTransition(candidate, candidate), "successor");
  admitCliChanges(["M\tnpm/cli/src/cli.ts", "A\tnpm/cli/src/native/inventory.ts"], "addition");
  admitCliChanges(
    ["M\tnpm/cli/src/native/inventory.ts", "M\tnpm/cli/tests/native-targets.test.ts"],
    "successor",
  );
});

void test("missing, changed and duplicate dispatch branches refuse in both source transitions", () => {
  for (const previous of [initial, candidate]) {
    for (const changed of [
      initial,
      candidate.replace(LAZY_NATIVE_BRANCH, LAZY_NATIVE_BRANCH + LAZY_NATIVE_BRANCH),
      candidate.replace('args[0] === "native"', 'args[0] === "native-other"'),
      candidate.replace('import("./native/cli.js")', 'import("./native/unreviewed.js")'),
    ]) {
      assert.notEqual(changed, candidate);
      assert.throws(() => cliSourceTransition(changed, previous));
    }
  }
  assert.throws(() =>
    cliSourceTransition(
      candidate,
      candidate.replace(LAZY_NATIVE_BRANCH, LAZY_NATIVE_BRANCH.repeat(2)),
    ),
  );
});

void test("the whole ordinary wrapper remains protected after the base already owns the feature", () => {
  for (const previous of [initial, candidate]) {
    for (const changed of [
      `${candidate}\n`,
      candidate.replace("assertMatchingNativeVersion();", "void 0;"),
      candidate.replace("import { createRequire }", "import { createRequire, registerHooks }"),
      candidate.replace('require("@vizejs/native")', 'require("different-native-provider")'),
    ]) {
      assert.notEqual(changed, candidate);
      assert.throws(() => cliSourceTransition(changed, previous));
    }
  }
});

void test("initial admission still refuses modifications to preexisting feature files", () => {
  for (const change of [
    "M\tnpm/cli/src/native/inventory.ts",
    "M\tnpm/cli/tests/native-targets.test.ts",
  ]) {
    assert.throws(() => admitCliChanges([change], "addition"));
    admitCliChanges([change], "successor");
  }
});

void test("both transitions refuse deletions, renames, type changes and foreign CLI ownership", () => {
  for (const transition of ["addition", "successor"] as const) {
    for (const change of [
      "D\tnpm/cli/src/native/inventory.ts",
      "T\tnpm/cli/src/native/inventory.ts",
      "R100\tnpm/cli/src/native/inventory.ts\tnpm/cli/src/native/renamed.ts",
      "M\tnpm/cli/src/init.ts",
      "M\tnpm/cli/vite.config.ts",
      "M\tnpm/cli/package.json",
      "M\tnpm/cli/bin/vize",
      "M\tnpm/cli/src/native/../init.ts",
      "M\tnpm/cli/src/native/nested/inventory.ts",
    ])
      assert.throws(() => admitCliChanges([change], transition));
  }
});

void test("real Git initial and later native edits keep ordinary changes outside admission", () => {
  const fixture = mkdtempSync(path.join(os.tmpdir(), "vize-native-cli-custody-"));
  try {
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "core.autocrlf=false",
          "-c",
          `core.hooksPath=${path.join(fixture, "no-hooks")}`,
          "-c",
          "user.name=Vize Fixture",
          "-c",
          "user.email=fixture@vize.invalid",
          "-c",
          "commit.gpgSign=false",
          ...args,
        ],
        { cwd: fixture, encoding: "utf8" },
      );
    const write = (file: string, source: string) => {
      const filename = path.join(fixture, file);
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, source);
    };
    const commit = (message: string) => {
      git("add", ".");
      git("commit", "--quiet", "-m", message);
      return git("rev-parse", "HEAD").trim();
    };
    const changes = (base: string) =>
      git("diff", "--no-renames", "--name-status", base, "HEAD", "--", "npm/cli")
        .trim()
        .split("\n")
        .filter(Boolean);
    git("init", "--quiet");
    write("npm/cli/src/cli.ts", initial);
    write("npm/cli/src/init.ts", "export const unchanged = true;\n");
    const ordinaryBase = commit("fixture: ordinary CLI");
    write("npm/cli/src/cli.ts", candidate);
    write("npm/cli/src/native/inventory.ts", 'export const inventory = "before";\n');
    write("npm/cli/tests/native-targets.test.ts", "export {};\n");
    const featureBase = commit("fixture: native feature");
    const initialMode = cliSourceTransition(
      git("show", "HEAD:npm/cli/src/cli.ts"),
      git("show", `${ordinaryBase}:npm/cli/src/cli.ts`),
    );
    assert.equal(initialMode, "addition");
    admitCliChanges(changes(ordinaryBase), initialMode);
    write("npm/cli/src/native/inventory.ts", 'export const inventory = "after";\n');
    write("npm/cli/tests/native-targets.test.ts", "export {};\n// Updated owned feature test.\n");
    commit("fixture: later native implementation");
    const successorMode = cliSourceTransition(
      git("show", "HEAD:npm/cli/src/cli.ts"),
      git("show", `${featureBase}:npm/cli/src/cli.ts`),
    );
    assert.equal(successorMode, "successor");
    assert.deepEqual(changes(featureBase), [
      "M\tnpm/cli/src/native/inventory.ts",
      "M\tnpm/cli/tests/native-targets.test.ts",
    ]);
    admitCliChanges(changes(featureBase), successorMode);
    write("npm/cli/src/init.ts", "export const unchanged = false;\n");
    commit("fixture: forbidden ordinary change");
    assert.throws(() => admitCliChanges(changes(featureBase), successorMode));
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
