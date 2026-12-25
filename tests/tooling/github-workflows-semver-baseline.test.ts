import { readToolingProgram } from "./support/program-path.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  adaptPublishedManifest,
  adaptWorkspaceDependency,
  compareVersions,
  hasRegistryBaseline,
  renamedPackages,
  verifyChecksum,
} from "../../.x/ci/commands/github/semver-baseline.ts";
import { recordedCrate } from "../../.x/support/role-move-source.ts";
import { parse } from "yaml";
import { repoRoot } from "./_helpers/tool-commands.ts";
import { writeFakeCommand } from "./support/fake-command.ts";

test("immutable renamed-package baseline rejects corruption and preserves old manifest API", () => {
  const source =
    '[package]\nname = "vize_l1_to_l2"\nversion = "0.428.1"\n[lib]\nname = "vize_l1_to_l2"\npath = "src/lib.rs"\n[dependencies.vize_l0]\npackage = "vize_carton"\nversion = "=0.428.1"\n';
  const adapted = adaptPublishedManifest(source, "vize_l1_to_l2", "vize_ir_l1_to_l2", "0.428.1");
  assert.equal(adapted.replaceAll("vize_ir_l1_to_l2", "vize_l1_to_l2"), source);
  assert.match(
    adaptWorkspaceDependency(
      '[workspace.dependencies]\nvize_l1_to_l2 = { path = "davinci/vize_l1_to_l2", version = "=0.427.99" }\n',
      "vize_l1_to_l2",
      "vize_ir_l1_to_l2",
    ),
    /vize_l1_to_l2 = \{ path = "davinci\/vize_l1_to_l2", version = "=0\.427\.99", package = "vize_ir_l1_to_l2" \}/u,
  );
  assert.throws(
    () =>
      adaptPublishedManifest(
        source.replaceAll("0.428.1", "0.429.0"),
        "vize_l1_to_l2",
        "vize_ir_l1_to_l2",
        "0.428.1",
      ),
    /identity mismatch/u,
  );
  assert.equal(compareVersions("0.429.0", "0.428.1") > 0, true);
  assert.equal(compareVersions("0.429.0-beta.1", "0.429.0") < 0, true);
  assert.throws(() => verifyChecksum(Buffer.from("changed API"), renamedPackages[2][3]));
  assert.doesNotThrow(() =>
    verifyChecksum(
      Buffer.alloc(0),
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    ),
  );
  assert.throws(() => hasRegistryBaseline("", "vize_ir_l1", "0.429.0"), /empty/u);
  assert.equal(
    hasRegistryBaseline(
      '{"name":"vize_ir_l1","vers":"0.429.0","yanked":false}',
      "vize_ir_l1",
      "0.429.0",
    ),
    true,
  );
});

test("every checked package that changed its name has the baseline of its last old name", () => {
  const workflow = parse(
    fs.readFileSync(path.join(repoRoot, ".github/workflows/check.yml"), "utf8"),
  ) as { jobs: Record<string, { strategy: { matrix: { crate: string[] } } }> };
  const renamed = workflow.jobs["semver-checks"]!.strategy.matrix.crate.map((name) => [
    name,
    recordedCrate(name),
  ]).filter(([name, before]) => name !== before);
  assert.ok(renamed.length > 0);
  assert.deepEqual(
    Object.fromEntries(renamedPackages.map(([name, before]) => [name, before])),
    Object.fromEntries(renamed),
  );
});

test("registry failures cannot turn the first-publish baseline into a skipped check", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-semver-registry-"));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(root, "next", "l1_to_l2"), { recursive: true });
  fs.writeFileSync(path.join(root, "Cargo.toml"), '[workspace.package]\nversion = "0.936.0"\n');
  fs.writeFileSync(
    path.join(root, "next", "l1_to_l2", "Cargo.toml"),
    '[package]\nname = "vize_ir_l1_to_l2"\nversion.workspace = true\n',
  );
  writeFakeCommand(
    bin,
    "curl",
    readToolingProgram("commands/github-workflows-semver-baseline/curl.js"),
  );
  try {
    for (const [mode, diagnostic] of [
      ["403", /registry request failed/u],
      ["malformed", /invalid registry index/u],
      ["404", /archive checksum mismatch/u],
      ["registered", undefined],
    ] as const) {
      const output = fs.mkdtempSync(path.join(root, "baseline-"));
      const result = spawnSync(
        process.execPath,
        [
          path.join(repoRoot, ".x/ci/commands/github/semver-baseline.ts"),
          "vize_ir_l1_to_l2",
          output,
        ],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
            SEMVER_REGISTRY_MODE: mode,
          },
        },
      );
      if (diagnostic) {
        assert.notEqual(result.status, 0, mode);
        assert.match(result.stderr, diagnostic);
      } else {
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, "");
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a renamed package uses the exact Git parent source and version before registry lookup", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-semver-git-"));
  const git = (args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);
    return result.stdout.trim();
  };
  const oldCrate = path.join(root, "davinci", "vize_l1_to_l2");
  const oldSource = 'pub fn initial_fourteen_api() -> &\'static str { "exact parent" }\n';
  fs.mkdirSync(path.join(oldCrate, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "Cargo.toml"),
    '[workspace.package]\nversion = "0.427.99"\n[workspace.dependencies]\nvize_l1_to_l2 = { path = "davinci/vize_l1_to_l2", version = "=0.427.99" }\n',
  );
  fs.writeFileSync(
    path.join(oldCrate, "Cargo.toml"),
    '[package]\nname = "vize_l1_to_l2"\nversion.workspace = true\n[dependencies]\nvize_l1.workspace = true\n',
  );
  fs.writeFileSync(path.join(oldCrate, "src/lib.rs"), oldSource);
  git(["init", "-q"]);
  git(["add", "."]);
  git([
    "-c",
    "user.name=Vize",
    "-c",
    "user.email=vize@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "exact API parent",
  ]);
  const base = git(["rev-parse", "HEAD"]);
  const newCrate = path.join(root, "next", "l1_to_l2");
  fs.mkdirSync(path.dirname(newCrate), { recursive: true });
  fs.renameSync(oldCrate, newCrate);
  fs.writeFileSync(
    path.join(newCrate, "Cargo.toml"),
    '[package]\nname = "vize_ir_l1_to_l2"\nversion.workspace = true\n',
  );
  fs.writeFileSync(path.join(newCrate, "src/lib.rs"), "pub fn changed_current_api() {}\n");
  const run = (revision: string) =>
    spawnSync(
      process.execPath,
      [
        path.join(repoRoot, ".x/ci/commands/github/semver-baseline.ts"),
        "vize_ir_l1_to_l2",
        fs.mkdtempSync(path.join(root, "baseline-")),
        revision,
      ],
      { cwd: root, encoding: "utf8" },
    );
  try {
    const exact = run(base);
    assert.equal(exact.status, 0, exact.stderr);
    const baseline = exact.stdout.trim();
    assert.equal(fs.readFileSync(path.join(baseline, "src/lib.rs"), "utf8"), oldSource);
    const manifest = fs.readFileSync(path.join(baseline, "Cargo.toml"), "utf8");
    assert.match(manifest, /name = "vize_ir_l1_to_l2"/u);
    assert.match(manifest, /vize_l1\.workspace = true/u);
    const workspace = fs.readFileSync(path.resolve(baseline, "../../Cargo.toml"), "utf8");
    assert.match(workspace, /version = "0\.427\.99"/u);
    assert.match(
      workspace,
      /vize_l1_to_l2 = \{ path = "davinci\/vize_l1_to_l2", version = "=0\.427\.99"\s*, package = "vize_ir_l1_to_l2" \}/u,
    );
    assert.match(exact.stderr, new RegExp(base));
    assert.notEqual(run("missing-base").status, 0);
    // Once the package already exists in the base, preserve --baseline-rev.
    git(["add", "Cargo.toml", "davinci", "compiler"]);
    git([
      "-c",
      "user.name=Vize",
      "-c",
      "user.email=vize@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "renamed package",
    ]);
    const registered = run(git(["rev-parse", "HEAD"]));
    assert.equal(registered.status, 0, registered.stderr);
    assert.equal(registered.stdout, "");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("release SemVer invokes the required check with the immutable baseline and fails closed", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-semver-baseline-"));
  const bin = path.join(root, "bin");
  const runnerTemp = path.join(root, "runner");
  const log = path.join(root, "cargo.jsonl");
  const helperLog = path.join(root, "helper.jsonl");
  fs.mkdirSync(bin);
  fs.mkdirSync(runnerTemp);
  fs.writeFileSync(path.join(runnerTemp, "semver-change-marker.txt"), "");
  writeFakeCommand(
    bin,
    "cargo",
    readToolingProgram("commands/github-workflows-semver-baseline/cargo.js"),
  );
  writeFakeCommand(
    bin,
    "semver-node",
    readToolingProgram("commands/github-workflows-semver-baseline/semver-node.js"),
  );
  // This dispatch fixture has no merge parent; the exact-base test uses real Git.
  writeFakeCommand(
    bin,
    "git",
    readToolingProgram(
      "commands/fixture-tool-matrix-compiler/vize-requires-explicit-zero-file-expectation.js",
    ),
  );
  const script = path.join(repoRoot, ".x/ci/commands/github/check-semver.ts");
  const run = (extra: NodeJS.ProcessEnv = {}) => {
    fs.writeFileSync(log, "");
    fs.writeFileSync(helperLog, "");
    return spawnSync(process.execPath, [script, "vize_ir_l1_to_l2"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        RUNNER_TEMP: runnerTemp,
        BASELINE_REV: "",
        SEMVER_TEST_LOG: log,
        SEMVER_HELPER_LOG: helperLog,
        VIZE_SEMVER_NODE: path.join(bin, "semver-node"),
        SEMVER_TEST_ROOT: "",
        SEMVER_TEST_FAIL: "",
        ...extra,
      },
    });
  };
  const logged = () =>
    fs
      .readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  try {
    const baselineRoot = path.join(root, "old published API");
    const first = run({ SEMVER_TEST_ROOT: baselineRoot });
    assert.equal(first.status, 0, `${first.stderr}\n${first.stdout}`);
    assert.deepEqual(logged(), [
      [
        "semver-checks",
        "check-release",
        "--package",
        "vize_ir_l1_to_l2",
        "--color",
        "never",
        "--baseline-root",
        baselineRoot,
      ],
    ]);
    assert.equal(fs.readFileSync(helperLog, "utf8").trim().split("\n").length, 1);
    assert.deepEqual(fs.readdirSync(runnerTemp), ["semver-change-marker.txt"]);

    const registered = run();
    assert.equal(registered.status, 0, registered.stderr);
    assert.deepEqual(logged(), [
      ["semver-checks", "check-release", "--package", "vize_ir_l1_to_l2", "--color", "never"],
    ]);

    const failed = run({ SEMVER_TEST_FAIL: "1" });
    assert.notEqual(failed.status, 0);
    assert.deepEqual(logged(), []);
    assert.deepEqual(fs.readdirSync(runnerTemp), ["semver-change-marker.txt"]);

    const explicit = run({ BASELINE_REV: "verified-base" });
    assert.equal(explicit.status, 0, explicit.stderr);
    assert.deepEqual(logged(), [
      [
        "semver-checks",
        "check-release",
        "--package",
        "vize_ir_l1_to_l2",
        "--color",
        "never",
        "--baseline-rev",
        "verified-base",
      ],
    ]);
    assert.equal(JSON.parse(fs.readFileSync(helperLog, "utf8").trim()).at(-1), "verified-base");
    const renamedBase = run({ BASELINE_REV: "verified-old-base", SEMVER_TEST_ROOT: baselineRoot });
    assert.equal(renamedBase.status, 0, renamedBase.stderr);
    assert.deepEqual(logged(), [
      [
        "semver-checks",
        "check-release",
        "--package",
        "vize_ir_l1_to_l2",
        "--color",
        "never",
        "--baseline-root",
        baselineRoot,
      ],
    ]);
    assert.equal(JSON.parse(fs.readFileSync(helperLog, "utf8").trim()).at(-1), "verified-old-base");
    fs.writeFileSync(
      path.join(runnerTemp, "semver-change-marker.txt"),
      "chore(x): drop a field\n\nBREAKING CHANGE: removed.\n",
    );
    const breaking = run();
    assert.equal(breaking.status, 0, breaking.stderr);
    assert.deepEqual(logged(), [
      [
        "semver-checks",
        "check-release",
        "--package",
        "vize_ir_l1_to_l2",
        "--color",
        "never",
        "--release-type",
        "major",
      ],
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
