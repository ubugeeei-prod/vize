import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changedPaths,
  planSourceChecks,
} from "../../.x/support/compat/github/plan-source-checks.ts";
import { planAffectedRust } from "../../.x/support/compat/github/plan-affected-rust.ts";
import { planToolingTests } from "../../.x/support/compat/github/plan-tooling-tests.mjs";
import { planPrChecks, prCheckOutputs } from "../../.x/support/compat/github/plan-pr-checks.ts";
import { rustRoots } from "../../.x/support/repository-layout.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const packages = ["compiler", "unrelated"].map((name) => ({
  id: name,
  name,
  manifest_path: `${root}crates/${name}/Cargo.toml`,
  dependencies: [],
}));
const metadata = {
  packages,
  workspace_members: packages.map((pkg) => pkg.id),
  workspace_root: root,
};

void test("real compiled Markdown and budget witnesses select both Rust planners", () => {
  const witnesses = [
    [
      "next/l1_to_l2/src/pass/cfg/source.rs",
      "../../../../../../docs/next/plan/complexity-metrics.md",
    ],
    ["shared/shared_lib/tests/key_manifests.rs", "../../../docs/next/plan/key-manifests.md"],
    [
      "shared/shared_lib/tests/fact_alpha/main.rs",
      "../../../../docs/next/plan/fact-alpha-schemas.md",
    ],
    ["shared/incremental/src/summary.rs", "../../../docs/next/plan/budgets.toml"],
  ];
  for (const [source, literal] of witnesses) {
    assert.ok(readFileSync(resolve(root, source), "utf8").includes(`include_str!("${literal}")`));
    const absolute = resolve(root, source, "..", literal);
    assert.ok(existsSync(absolute), absolute);
    const path = absolute.slice(root.length);
    assert.deepEqual(planSourceChecks([path]), {
      rust: true,
      js: true,
      tooling: true,
      playground: true,
    });
    const plan = planAffectedRust(metadata, [path]);
    assert.equal(plan.scope, "workspace", path);
    assert.deepEqual(plan.packages, ["compiler", "unrelated"], path);
    assert.ok(plan.reasons.includes(`shared or unknown input: ${path}`));
  }
});

void test("plan contracts remain conservative across renames while ordinary prose stays exempt", () => {
  for (const path of [
    "docs/next/plan/new-contract.mdx",
    "docs/next/plan/remarks.schema.json",
    "docs/next/plan/reach-budgets.toml",
    "docs/next/plan/completion-2026-10-04.md",
  ]) {
    assert.equal(planSourceChecks([path]).rust, true, path);
    assert.equal(planSourceChecks([path]).playground, true, path);
    assert.equal(planAffectedRust(metadata, [path]).scope, "workspace", path);
  }
  for (const path of [
    "docs/guide/example.md",
    "docs/next/decisions/change.md",
    "docs/next/plan/completion-2026-10-03.md",
  ]) {
    assert.equal(planSourceChecks([path]).rust, false, path);
    assert.equal(planAffectedRust(metadata, [path]).scope, "none", path);
  }
});

void test("the actual exempt ledger has no compiled Rust consumer and still selects tooling", () => {
  const ledger = "docs/next/plan/completion-2026-10-03.md";
  assert.ok(readFileSync(join(root, ledger), "utf8").startsWith("# Native completion ledger"));
  const rustFiles = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? rustFiles(path) : entry.name.endsWith(".rs") ? [path] : [];
    });
  for (const source of rustRoots.flatMap((directory) => rustFiles(join(root, directory)))) {
    const text = readFileSync(source, "utf8");
    for (const [, literal] of text.matchAll(/\binclude_(?:str|bytes)!\s*\(\s*"([^"]+)"/g)) {
      assert.notEqual(resolve(dirname(source), literal), resolve(root, ledger), source);
    }
  }
  assert.ok(
    planToolingTests([ledger]).tests.includes("tests/tooling/compiled-docs-inputs.test.ts"),
  );
  for (const eventName of ["pull_request", "merge_group"]) {
    assert.deepEqual(planSourceChecks([ledger], eventName), {
      rust: false,
      js: false,
      tooling: false,
      playground: false,
    });
    const affected = planAffectedRust(metadata, [ledger], eventName);
    assert.equal(affected.scope, "none");
    assert.deepEqual(affected.packages, []);
  }
  // Product dependency selection is distinct from mandatory queue Rust policy.
  const names = ["vize_ast", "vize_inspector"];
  const queue = planPrChecks({
    paths: [ledger],
    eventName: "merge_group",
    labels: [],
    workspace: [],
    cargoMetadata: {
      workspace_root: root,
      workspace_members: names,
      packages: names.map((name) => ({
        id: name,
        name,
        manifest_path: `${root}crates/${name}/Cargo.toml`,
        dependencies: [],
      })),
    },
  });
  assert.equal(queue.rust.scope, "workspace");
  assert.deepEqual(queue.rust.packages, names);
  assert.deepEqual(
    queue.rust.cargoArgs,
    names.flatMap((name) => ["--package", name]),
  );
  assert.equal(prCheckOutputs(queue).rust, "true");
  assert.deepEqual(queue.js.groups, []);
  assert.deepEqual(queue.native.matrix, { lane: ["none"] });
});

void test("mutating the compiled CLI schema selects Rust while unrelated package schemas stay narrow", () => {
  const path = "cli/npm/vize/schemas/vize.config.schema.json";
  const source = readFileSync(resolve(root, "cli/shared/src/config.rs"), "utf8");
  assert.ok(source.includes(`include_str!("../../${path.slice("cli/".length)}")`));
  assert.ok(source.includes("fs::write(&schema_path, VIZE_CONFIG_SCHEMA)"));
  const cwd = mkdtempSync(join(tmpdir(), "vize-compiled-schema-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), '{"type":"object"}\n');
    git("add", ".");
    git("commit", "-qm", "initial schema");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(cwd, path), '{"type":"object","required":["compiler"]}\n');
    git("commit", "-qam", "mutated schema");
    const paths = changedPaths(base, git("rev-parse", "HEAD"), cwd);
    assert.deepEqual(paths, [path]);
    assert.deepEqual(planSourceChecks(paths), {
      rust: true,
      js: true,
      tooling: true,
      playground: true,
    });
    assert.equal(planAffectedRust(metadata, paths).scope, "workspace");
    assert.deepEqual(planAffectedRust(metadata, paths).packages, ["compiler", "unrelated"]);
    assert.equal(planSourceChecks(["cli/npm/vize/schemas/unrelated.schema.json"]).rust, false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
