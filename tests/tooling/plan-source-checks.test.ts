import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  unlinkSync,
  mkdirSync,
  renameSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  changedPaths,
  planSourceChecks,
} from "../../.x/support/compat/github/plan-source-checks.ts";

void test("compiler and CI changes run both source gates", () => {
  for (const path of [
    "semantic/project/src/rules/provide_inject/index.rs",
    ".github/workflows/check.yml",
    "Cargo.lock",
  ]) {
    assert.deepEqual(
      planSourceChecks([path]),
      {
        rust: true,
        js: true,
        tooling: path === ".github/workflows/check.yml",
        playground: path !== "semantic/project/src/rules/provide_inject/index.rs",
      },
      path,
    );
  }
});

void test("package changes run package tests while documentation stays fast", () => {
  assert.deepEqual(planSourceChecks(["builders/rspack/src/scoped-css.test.ts"]), {
    rust: false,
    js: true,
    tooling: false,
    playground: false,
  });
  assert.deepEqual(planSourceChecks(["docs/guide/example.md", "README.md", "AGENTS.md"]), {
    rust: false,
    js: false,
    tooling: false,
    playground: false,
  });
});

void test("the project config projection embedded by Rust runs all consuming source gates", () => {
  assert.deepEqual(planSourceChecks(["shared/carton/src/config/loader/vite-runtime.mjs"]), {
    rust: true,
    js: true,
    tooling: false,
    playground: true,
  });
});

void test("merge groups use the same product input selection on their merge candidate", () => {
  for (const paths of [
    [],
    ["docs/guide/example.md"],
    ["docs/guide/example.mdx"],
    [".changeset/example.md"],
    ["README.md"],
    ["AGENTS.md", "docs/content/ja/index.md"],
    ["docs/guide/example.md", "ui/ui/src/index.ts"],
    ["cli/vize/README.md"],
    ["ui/ui/src/index.ts"],
    ["next/l1/src/lib.rs"],
  ]) {
    assert.deepEqual(
      planSourceChecks(paths, "merge_group"),
      planSourceChecks(paths, "pull_request"),
    );
  }
  assert.deepEqual(planSourceChecks(["README.md"], "pull_request"), {
    rust: false,
    js: false,
    tooling: false,
    playground: false,
  });
});

void test("unknown planning contexts fail rather than selecting a partial suite", () => {
  for (const event of ["push", "workflow_dispatch", "", null]) {
    assert.throws(() => planSourceChecks(["README.md"], event), /planning context/);
  }
});

void test("the CLI preserves a docs-only skip in both comparison contexts", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-queue-plan-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const script = fileURLToPath(
    new URL("../../.x/support/compat/github/plan-source-checks.ts", import.meta.url),
  );
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(join(cwd, "docs/guide"), { recursive: true });
    writeFileSync(join(cwd, "docs/guide/example.md"), "before\n");
    git("add", ".");
    git("commit", "-qm", "add docs");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(cwd, "docs/guide/example.md"), "after\n");
    git("commit", "-qam", "update docs");
    const head = git("rev-parse", "HEAD");
    for (const [context, expected] of [
      [[], false],
      [["merge_group"], false],
    ] as const) {
      const output = join(cwd, `output-${context[0] ?? "pull_request"}`);
      const run = spawnSync(process.execPath, [script, base, head, ...context], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: "" },
      });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(
        readFileSync(output, "utf8"),
        ["rust", "js", "tooling", "playground"]
          .map((lane) => `${lane}=${String(expected)}\n`)
          .join(""),
      );
    }
    const invalid = spawnSync(process.execPath, [script, base, head, "push"], {
      cwd,
      encoding: "utf8",
    });
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.stderr, /invalid source planning context/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

void test("unknown source directories fail closed", () => {
  assert.deepEqual(planSourceChecks(["new-runtime/src/index.ts"]), {
    rust: true,
    js: true,
    tooling: true,
    playground: true,
  });
});

void test("release sources and tooling tests require the script gate", () => {
  for (const path of [
    ".x/support/release/release/main.ts",
    ".x/commands/release/promote.rs",
    "tests/tooling/release/release-workflow.test.ts",
    ".github/workflows/release.yml",
  ]) {
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: false, js: false, tooling: true, playground: false },
      path,
    );
  }
});

void test("coverage goldens run the Rust fixture gate", () => {
  assert.deepEqual(planSourceChecks(["tests/expected/vapor/element.snap"]), {
    rust: true,
    js: false,
    tooling: false,
    playground: false,
  });
});

void test("corpus test-support manifests, sources and laws require Rust validation", () => {
  for (const path of [
    "tests/davinci_test_support/Cargo.toml",
    "tests/davinci_test_support/src/corpus.rs",
    "tests/davinci_test_support/src/corpus/io_tests.rs",
  ]) {
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: true, js: false, tooling: false, playground: false },
      path,
    );
    assert.deepEqual(planSourceChecks([path], "merge_group"), planSourceChecks([path]));
  }
});

void test("compiler, Vite, and playground changes run browser snapshots", () => {
  for (const path of [
    "compiler/vapor/src/generate.rs",
    "builders/vite/src/index.ts",
    "playground/e2e/sfc-compile.test.ts",
  ]) {
    assert.equal(planSourceChecks([path]).playground, true, path);
  }
});

void test("every canonical level and conversion crate retains browser validation after renames", () => {
  for (const crate of [
    "shared/shared_lib",
    "shared/shared_lib_derive",
    "next/l1",
    "next/l2",
    "next/l3",
    "next/emitter",
    "next/l1_to_l2",
    "next/l2_to_l3",
    "next/l4_ssr",
  ]) {
    const path = `${crate}/src/lib.rs`;
    assert.deepEqual(
      planSourceChecks([path]),
      { rust: true, js: true, tooling: false, playground: true },
      path,
    );
  }
});

void test("upstream fork changes retain Rust and JavaScript validation", () => {
  assert.deepEqual(planSourceChecks([".x/upstream/forks/oxc_parser/src/lib.rs"]), {
    rust: true,
    js: true,
    tooling: false,
    playground: false,
  });
});

void test("deleted and moved source files still select both gates", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-source-checks-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(join(cwd, "typechecker/typechecker"), { recursive: true });
    writeFileSync(join(cwd, "typechecker/typechecker/lib.rs"), "pub fn example() {}\n");
    git("add", ".");
    git("commit", "-qm", "add source");
    const base = git("rev-parse", "HEAD");
    unlinkSync(join(cwd, "typechecker/typechecker/lib.rs"));
    git("add", "-u");
    git("commit", "-qm", "remove source");
    const paths = changedPaths(base, git("rev-parse", "HEAD"), cwd);
    assert.deepEqual(paths, ["typechecker/typechecker/lib.rs"]);
    assert.deepEqual(planSourceChecks(paths), {
      rust: true,
      js: true,
      tooling: false,
      playground: false,
    });

    writeFileSync(join(cwd, "typechecker/typechecker/lib.rs"), "pub fn example() {}\n");
    git("add", ".");
    git("commit", "-qm", "restore source");
    const beforeMove = git("rev-parse", "HEAD");
    mkdirSync(join(cwd, "docs"));
    renameSync(join(cwd, "typechecker/typechecker/lib.rs"), join(cwd, "docs", "lib.rs"));
    git("add", "-A");
    git("commit", "-qm", "move source");
    const movedPaths = changedPaths(beforeMove, git("rev-parse", "HEAD"), cwd);
    assert.deepEqual(movedPaths, ["docs/lib.rs", "typechecker/typechecker/lib.rs"]);
    assert.deepEqual(planSourceChecks(movedPaths), {
      rust: true,
      js: true,
      tooling: true,
      playground: true,
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

void test("only Markdown documentation exemptions can avoid the Rust fallback", () => {
  for (const file of [
    "docs/runtime.mjs",
    "docs/fixture.vue",
    "docs/contracts.json",
    ".changeset/check.ts",
  ]) {
    assert.equal(planSourceChecks([file]).rust, true, file);
  }
  for (const file of ["docs/design.md", "docs/design.mdx", ".changeset/release.md"]) {
    assert.equal(planSourceChecks([file]).rust, false, file);
  }
});
