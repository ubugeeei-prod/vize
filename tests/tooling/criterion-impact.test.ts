import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CRITERION_SUITES,
  resolveSuiteSelection,
} from "../../.x/benchmarks/scripts/criterion-ab.ts";
import {
  changedPathsBetween,
  parseNameStatusZ,
  selectCriterionSuites,
} from "../../.x/benchmarks/scripts/criterion-impact.ts";
import { rustPackageDirectory } from "../../.x/support/repository-layout.ts";

const repoDir = "/repo";
const checkout = fileURLToPath(new URL("../../", import.meta.url));
const suiteNames = CRITERION_SUITES.map((suite) => suite.package);

function git(cwd: string, args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`.trim());
  return result.stdout.trim();
}

function commit(cwd: string, message: string): string {
  git(cwd, ["add", "."]);
  git(cwd, ["-c", "user.name=Vize", "-c", "user.email=vize@example.com", "commit", "-qm", message]);
  return git(cwd, ["rev-parse", "HEAD"]);
}

function metadata(dependencies: Record<string, string[]> = {}) {
  const names = ["vize", "vize_atelier_core", ...suiteNames];
  const packages = names.map((name) => ({
    id: `${name}@0.1.0`,
    name,
    manifest_path:
      name === "vize_benchmarks"
        ? `${repoDir}/.x/benchmarks/crates/vize/Cargo.toml`
        : `${repoDir}/${rustPackageDirectory(checkout, name)}/Cargo.toml`,
  }));
  const effectiveDependencies: Record<string, string[]> = {
    vize_benchmarks: ["vize"],
    ...dependencies,
  };
  return {
    packages,
    workspace_members: packages.map((pkg) => pkg.id),
    resolve: {
      nodes: packages.map((pkg) => ({
        id: pkg.id,
        dependencies: (effectiveDependencies[pkg.name] ?? []).map((name) => `${name}@0.1.0`),
      })),
    },
  };
}

test("Criterion impact parser preserves both sides of renamed Rust paths", () => {
  assert.deepEqual(
    parseNameStatusZ(
      "M\0cli/vize/src/main.rs\0R100\0compiler/old/src/lib.rs\0compiler/new/src/lib.rs\0",
    ),
    ["cli/vize/src/main.rs", "compiler/old/src/lib.rs", "compiler/new/src/lib.rs"],
  );
});

test("Criterion impact diff excludes base-only changes after the feature fork", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-criterion-impact-"));
  fs.mkdirSync(path.join(root, "cli", "vize"), { recursive: true });
  git(root, ["init", "-q", "--initial-branch=main"]);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  commit(root, "base");

  git(root, ["switch", "-qc", "feature"]);
  fs.writeFileSync(path.join(root, "cli", "vize", "feature.rs"), "feature\n");
  const headSha = commit(root, "feature");

  git(root, ["switch", "-q", "main"]);
  fs.writeFileSync(path.join(root, "Cargo.lock"), "base advanced\n");
  const baseSha = commit(root, "advance base");

  assert.deepEqual(changedPathsBetween(root, baseSha, headSha), ["cli/vize/feature.rs"]);
});

test("direct Criterion package changes select only their suite", () => {
  const result = selectCriterionSuites({
    changedPaths: ["formatter/formatter/src/lib.rs"],
    metadata: metadata(),
    repoDir,
  });

  assert.equal(result.mode, "scoped");
  assert.deepEqual(result.selected, ["vize_formatter"]);
});

test("Doctor reporter benchmarks are enrolled in scoped Criterion A/B runs", () => {
  const suite = CRITERION_SUITES.find(({ package: packageName }) => packageName === "vize_doctor");
  assert.deepEqual(suite, {
    package: "vize_doctor",
    benches: ["reporter"],
    label: "Doctor reporters",
  });

  const result = selectCriterionSuites({
    changedPaths: ["inspector/doctor/src/reporter/json.rs"],
    metadata: metadata(),
    repoDir,
  });

  assert.equal(result.mode, "scoped");
  assert.deepEqual(result.selected, ["vize_doctor"]);
});

test("Vapor source changes select the paired Davinci compile benchmark", () => {
  const suite = CRITERION_SUITES.find(
    ({ package: packageName }) => packageName === "vize_compiler_vapor",
  );
  assert.deepEqual(suite, {
    package: "vize_compiler_vapor",
    benches: ["davinci"],
    filter: "vapor_native_pair",
    label: "Davinci Vapor native/retained pairs",
  });
  const result = selectCriterionSuites({
    changedPaths: ["compiler/vapor/src/l3.rs"],
    metadata: metadata(),
    repoDir,
  });
  assert.deepEqual(result.selected, ["vize_compiler_vapor"]);
});

test("Vapor comparison fixture changes select the paired suite", () => {
  const result = selectCriterionSuites({
    changedPaths: [".x/benchmarks/scripts/vapor-compiler-fixtures.json"],
    metadata: metadata(),
    repoDir,
  });
  assert.deepEqual(result.selected, ["vize_compiler_vapor"]);
});

test("Doctor TUI benchmarks carry explicit reference-runner latency budgets", () => {
  const suite = CRITERION_SUITES.find(
    ({ package: packageName }) => packageName === "vize_benchmarks",
  );
  assert.deepEqual(suite, {
    package: "vize_benchmarks",
    benches: ["doctor_tui"],
    label: "Doctor TUI",
    absoluteBudgets: [
      { name: "doctor_tui_10k/first_frame_120x40", maxMedianNs: 20_000_000 },
      { name: "doctor_tui_input_to_frame_10k/selection", maxMedianNs: 1_000_000 },
      { name: "doctor_tui_input_to_frame_10k/search", maxMedianNs: 1_000_000 },
    ],
  });

  const direct = selectCriterionSuites({
    changedPaths: [".x/benchmarks/crates/vize/doctor_tui.rs"],
    metadata: metadata(),
    repoDir,
  });
  assert.deepEqual(direct.selected, ["vize_benchmarks"]);

  const dependency = selectCriterionSuites({
    changedPaths: ["cli/vize/src/commands/doctor/tui.rs"],
    metadata: metadata(),
    repoDir,
  });
  assert.deepEqual(dependency.selected, ["vize_benchmarks"]);
});

test("reverse dependency impact selects every suite that consumes a changed package", () => {
  const dependencies = Object.fromEntries(suiteNames.map((name) => [name, ["vize_atelier_core"]]));
  const result = selectCriterionSuites({
    changedPaths: ["compiler/legacy/atelier_core/src/lib.rs"],
    metadata: metadata(dependencies),
    repoDir,
  });

  assert.deepEqual(result.selected, suiteNames);
  assert.deepEqual(result.skipped, []);
});

function levelMetadata() {
  const result = metadata({
    vize_compiler_sfc: ["vize_compiler_emitter"],
    vize_compiler_vapor: ["vize_compiler_emitter"],
  });
  const level = {
    id: "vize_compiler_emitter@0.1.0",
    name: "vize_compiler_emitter",
    manifest_path: `${repoDir}/next/emitter/Cargo.toml`,
  };
  result.packages.push(level);
  result.workspace_members.push(level.id);
  result.resolve.nodes.push({ id: level.id, dependencies: [] });
  return result;
}

test("relocated level changes select every dependent compiler suite", () => {
  const result = selectCriterionSuites({
    changedPaths: ["next/emitter/src/targets/dom/artifact/buf/preamble.rs"],
    metadata: levelMetadata(),
    repoDir,
  });
  assert.equal(result.mode, "scoped");
  assert.deepEqual(result.selected, ["vize_compiler_sfc", "vize_compiler_vapor"]);
  assert.match(result.reason, /vize_compiler_emitter/);
});

test("hosted infrastructure fallback retains full coverage for level benchmark subjects", () => {
  for (const subject of ["Cargo.toml", "build.rs", "src/lib.rs", "benches/storage.rs"]) {
    const result = selectCriterionSuites({
      changedPaths: [".x/benchmarks/scripts/criterion-impact.ts", `next/emitter/${subject}`],
      metadata: levelMetadata(),
      repoDir,
      hostedFallback: true,
    });
    assert.equal(result.mode, "full", subject);
    assert.deepEqual(result.selected, suiteNames, subject);
  }
});

test("unowned level paths fail safe to the full inventory", () => {
  const result = selectCriterionSuites({
    changedPaths: ["next/new_level/src/lib.rs"],
    metadata: levelMetadata(),
    repoDir,
  });
  assert.equal(result.mode, "full");
  assert.deepEqual(result.selected, suiteNames);
  assert.match(result.reason, /not owned/);
});

test("non-Rust CLI fixture changes skip unrelated Criterion suites", () => {
  const result = selectCriterionSuites({
    changedPaths: ["docs/cli.md"],
    metadata: metadata(),
    repoDir,
  });

  assert.equal(result.mode, "scoped");
  assert.deepEqual(result.selected, []);
  assert.deepEqual(result.skipped, suiteNames);
  assert.match(result.reason, /none/);
});

test("lockfiles and shared benchmark infrastructure select the full inventory", () => {
  for (const changedPath of [
    "Cargo.lock",
    ".x/benchmarks/scripts/criterion-ab.ts",
    ".x/benchmarks/scripts/criterion-baselines.ts",
    ".x/benchmarks/scripts/criterion-summary.ts",
  ]) {
    const result = selectCriterionSuites({
      changedPaths: [changedPath],
      metadata: metadata(),
      repoDir,
    });
    assert.equal(result.mode, "full", changedPath);
    assert.deepEqual(result.selected, suiteNames, changedPath);
  }
});

test("hosted fallback smoke-runs Criterion infrastructure-only changes", () => {
  const result = selectCriterionSuites({
    changedPaths: [
      ".github/workflows/check.yml",
      ".github/workflows/03-criterion.yml",
      ".x/benchmarks/scripts/criterion-ab.ts",
      "typechecker/typechecker/tests/tier_l_incremental/main.rs",
      "tests/tooling/criterion-baselines.test.ts",
    ],
    metadata: metadata(),
    repoDir,
    hostedFallback: true,
  });

  assert.equal(result.mode, "hosted-smoke");
  assert.deepEqual(result.selected, ["vize_formatter"]);
  assert.deepEqual(
    result.skipped,
    suiteNames.filter((suite) => suite !== "vize_formatter"),
  );
  assert.match(result.reason, /Criterion infrastructure changed without Rust benchmark subjects/);
});

test("hosted fallback ignores nested src folders of test fixtures", () => {
  const result = selectCriterionSuites({
    changedPaths: [
      ".x/benchmarks/scripts/criterion-ab.ts",
      "cli/vize/tests/fixtures/component_api_hover/src/types.ts",
    ],
    metadata: metadata(),
    repoDir,
    hostedFallback: true,
  });

  assert.equal(result.mode, "hosted-smoke");
  assert.deepEqual(result.selected, ["vize_formatter"]);
});

test("hosted fallback preserves full Criterion coverage for Rust benchmark subjects", () => {
  const result = selectCriterionSuites({
    changedPaths: ["Cargo.lock", ".x/benchmarks/scripts/criterion-ab.ts"],
    metadata: metadata(),
    repoDir,
    hostedFallback: true,
  });

  assert.equal(result.mode, "full");
  assert.deepEqual(result.selected, suiteNames);
});

test("unowned foundational Rust paths fail safe to the full inventory", () => {
  const result = selectCriterionSuites({
    changedPaths: ["compiler/foundation/config.rs"],
    metadata: metadata(),
    repoDir,
  });

  assert.equal(result.mode, "full");
  assert.deepEqual(result.selected, suiteNames);
  assert.match(result.reason, /not owned/);
});

test("incomplete workspace metadata fails closed", () => {
  const incomplete = metadata();
  incomplete.packages = incomplete.packages.filter((pkg) => pkg.name !== "vize_formatter");
  incomplete.workspace_members = incomplete.packages.map((pkg) => pkg.id);

  assert.throws(
    () =>
      selectCriterionSuites({
        changedPaths: ["cli/vize/src/main.rs"],
        metadata: incomplete,
        repoDir,
      }),
    /Criterion package\(s\) missing/,
  );
});

test("Criterion driver validates scoped suite manifests", () => {
  const selection = resolveSuiteSelection({
    selected: ["vize_formatter", "vize_compiler_sfc"],
    reason: "fixture",
  });
  assert.deepEqual(selection.selected, ["vize_compiler_sfc", "vize_formatter"]);
  assert.throws(
    () => resolveSuiteSelection({ selected: ["unknown"], reason: "fixture" }),
    /unknown suites/,
  );
});
