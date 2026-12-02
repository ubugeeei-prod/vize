import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expected } from "./uncached-occurrence-inventory.ts";
import { budget } from "./uncached-occurrence-budget/budget.ts";
import { assertHosted, childEnvironment } from "./uncached-occurrence-runtime.ts";
import {
  hash,
  listed,
  object,
  run,
  verifyNames,
  verifyPassed,
  writeJson,
} from "./uncached-occurrence-process.ts";

function sha256(file: string): string {
  return hash(fs.readFileSync(file));
}
function outside(child: string, parent: string): boolean {
  return child !== parent && !child.startsWith(parent + path.sep);
}
function newPath(argument: string): string {
  const resolved = path.resolve(argument);
  return path.join(fs.realpathSync(path.dirname(resolved)), path.basename(resolved));
}
function checkSource(repository: string, output: string, phase: string): void {
  const git = (args: string[], suffix: string) =>
    run(
      "git",
      args,
      path.join(output, phase + "-" + suffix),
      repository,
      childEnvironment(process.env),
    ).stdout.trim();
  assert.equal(git(["rev-parse", "HEAD"], "revision"), expected.source);
  assert.equal(git(["rev-parse", "HEAD^{tree}"], "tree"), expected.tree);
  assert.equal(git(["status", "--porcelain=v1", "--untracked-files=all"], "status"), "");
  for (const [file, digest] of [...expected.files, ...expected.locks]) {
    const bytes = fs.readFileSync(path.join(repository, file));
    assert.equal(hash(bytes), digest, file);
    const retained = path.join(output, phase + "-source", file);
    fs.mkdirSync(path.dirname(retained), { recursive: true });
    fs.writeFileSync(retained, bytes, { flag: "wx" });
  }
}
export function cargoArtifact(stdout: string, repository: string, target: string) {
  const artifacts = stdout
    .trim()
    .split("\n")
    .map((line) => object(JSON.parse(line) as unknown))
    .filter(
      (row) =>
        row.reason === "compiler-artifact" &&
        typeof row.executable === "string" &&
        object(row.target).name === "vize_canon",
    );
  assert.equal(artifacts.length, 1, "one real newly compiled Canon libtest image required");
  const artifact = artifacts[0];
  assert.ok(artifact !== undefined);
  const compiledTarget = object(artifact.target);
  const profile = object(artifact.profile);
  assert.equal(artifact.fresh, false);
  assert.deepEqual(compiledTarget.kind, ["lib"]);
  assert.deepEqual(compiledTarget.crate_types, ["lib"]);
  assert.equal(compiledTarget.src_path, path.join(repository, "crates/vize_canon/src/lib.rs"));
  assert.equal(profile.test, true);
  assert.equal(profile.opt_level, "0");
  assert.equal(profile.debug_assertions, true);
  assert.equal(profile.overflow_checks, true);
  assert.ok(typeof artifact.executable === "string" && path.isAbsolute(artifact.executable));
  const original = fs.realpathSync(artifact.executable);
  assert.ok(original.startsWith(target + path.sep));
  const bytes = fs.readFileSync(original);
  assert.equal(bytes.subarray(0, 4).toString("hex"), "7f454c46");
  return { original, sha256: hash(bytes), profile, compiledTarget, fresh: artifact.fresh };
}
export function qualify(
  repositoryArgument: string,
  targetArgument: string,
  outputArgument: string,
): void {
  assert.equal(process.platform, "linux", "only a prospective real Linux Actions job may qualify");
  const repository = fs.realpathSync(repositoryArgument);
  const target = newPath(targetArgument);
  const output = newPath(outputArgument);
  assert.ok(outside(target, repository) && outside(output, repository));
  assert.ok(outside(output, target) && outside(target, output));
  fs.mkdirSync(output); // Reused evidence/output roots are rejected.
  const driverIdentity = assertHosted(output);
  writeJson(path.join(output, "protocol.json"), {
    source: expected.source,
    tree: expected.tree,
    exact: expected.exact,
    groups: expected.groups,
    stage: "prospective correctness only",
    performanceQualified: false,
    rootReviewRequired: true,
    oldNineHoldsUnchanged: true,
    realProjectStageAuthorized: false,
    build: "cargo test --locked --profile ci -p vize_canon --lib --no-run --message-format=json",
    budget,
    deadlineEpochSeconds: process.env.VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS,
    rawCapture:
      "direct regular file descriptors; original status precedes decoding; owned GNU timeout group required fully drained without forced cleanup",
    driverIdentity,
    groupControls: driverIdentity.controls,
    host: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      availableCpus: os.availableParallelism(),
      logicalCpus: os.cpus().length,
      cpus: os.cpus(),
    },
  });
  checkSource(repository, output, "before");
  fs.mkdirSync(target); // An independent, nonexistent target is mandatory.
  assert.deepEqual(fs.readdirSync(target), []);
  const empty = fs.statSync(target);
  writeJson(path.join(output, "empty-target.json"), {
    source: expected.source,
    tree: expected.tree,
    repository,
    target: fs.realpathSync(target),
    device: empty.dev,
    inode: empty.ino,
    empty: true,
  });
  const environment = childEnvironment(process.env, fs.realpathSync(target));
  for (const [command, args, name] of [
    ["rustc", ["-Vv"], "rustc"],
    ["cargo", ["-V"], "cargo"],
  ] as const) {
    const version = run(command, args, path.join(output, name), repository, environment).stdout;
    assert.match(version, command === "rustc" ? /^rustc 1\.100\.0 \(/u : /^cargo 1\.100\.0 \(/u);
    if (command === "rustc") assert.match(version, /^release: 1\.100\.0$/mu);
  }
  const build = run(
    "cargo",
    [
      "test",
      "--locked",
      "--profile",
      "ci",
      "-p",
      "vize_canon",
      "--lib",
      "--no-run",
      "--message-format=json",
    ],
    path.join(output, "build"),
    repository,
    environment,
  );
  const afterBuild = fs.statSync(target);
  assert.equal(afterBuild.dev, empty.dev);
  assert.equal(afterBuild.ino, empty.ino);
  const image = cargoArtifact(build.stdout, repository, fs.realpathSync(target));
  const binary = path.join(output, "canon-libtest");
  fs.copyFileSync(image.original, binary, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(binary, 0o755);
  assert.equal(sha256(binary), image.sha256);
  writeJson(path.join(output, "image.json"), {
    ...image,
    source: expected.source,
    tree: expected.tree,
    repository,
    binary,
    locks: expected.locks,
    target: fs.realpathSync(target),
    mode: "0755",
    buildMessagesSha256: sha256(path.join(output, "build/stdout.bin")),
  });
  checkSource(repository, output, "after-build");
  const names = listed(
    run(binary, ["--list", "--format", "terse"], path.join(output, "all-list"), repository).stdout,
  );
  assert.ok(names.length > 0);
  const ignored = listed(
    run(
      binary,
      ["--ignored", "--list", "--format", "terse"],
      path.join(output, "ignored-list"),
      repository,
    ).stdout,
  );
  for (const name of expected.exact) {
    assert.equal(names.filter((candidate) => candidate === name).length, 1, name);
    assert.ok(!ignored.includes(name), name + " must execute");
  }
  for (const group of expected.groups) {
    verifyNames(
      names.filter((name) => name.startsWith(group.prefix + "::")),
      group.names,
    );
    assert.deepEqual(
      ignored.filter((name) => name.startsWith(group.prefix + "::")),
      [],
    );
  }
  const positives: string[] = [];
  for (const [index, name] of expected.exact.entries()) {
    const result = run(
      binary,
      [name, "--exact", "--test-threads=1"],
      path.join(output, "exact-" + index),
      repository,
    );
    verifyPassed(result.stdout, [name]);
    positives.push(name);
  }
  const surrounding: unknown[] = [];
  for (const [index, group] of expected.groups.entries()) {
    const result = run(
      binary,
      [group.prefix, "--test-threads=1"],
      path.join(output, "surrounding-" + index),
      repository,
    );
    verifyPassed(result.stdout, group.names);
    surrounding.push({ group: group.prefix, passed: group.names, ignored: 0 });
  }
  run(
    "cargo",
    ["fmt", "--all", "--", "--check"],
    path.join(output, "fmt"),
    repository,
    environment,
  );
  run(
    "cargo",
    ["clippy", "--locked", "--profile", "ci", "-p", "vize_canon", "--lib", "--", "-D", "warnings"],
    path.join(output, "clippy"),
    repository,
    environment,
  );
  checkSource(repository, output, "after");
  assert.equal(
    run(
      "git",
      ["rev-parse", "HEAD"],
      path.join(output, "final-driver-head"),
      driverIdentity.driver,
      childEnvironment(process.env),
    ).stdout.trim(),
    driverIdentity.head,
  );
  assert.equal(
    run(
      "git",
      ["status", "--porcelain=v1", "--untracked-files=all"],
      path.join(output, "final-driver-status"),
      driverIdentity.driver,
      childEnvironment(process.env),
    ).stdout.trim(),
    "",
  );
  assert.equal(
    sha256(path.join(driverIdentity.driver, ".github/workflows/check.yml")),
    driverIdentity.workflowSha256,
  );
  assert.equal(sha256(binary), image.sha256);
  writeJson(path.join(output, "summary.json"), {
    source: expected.source,
    tree: expected.tree,
    imageSha256: image.sha256,
    exactExpected: 8,
    exactPassed: positives,
    surrounding,
    allExactAndNamedSurroundingPassed: true,
    correctnessQualified: true,
    performanceQualified: false,
    rootReviewRequired: true,
    oldNineHoldsUnchanged: true,
    realProjectStageAuthorized: false,
  });
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(
    process.argv.length,
    5,
    "source-directory target-directory output-directory required",
  );
  const [repository, target, output] = process.argv.slice(2);
  assert.ok(repository && target && output);
  qualify(repository, target, output);
}
