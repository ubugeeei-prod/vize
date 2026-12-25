import { beforeRoleNames } from "../../.x/support/role-move-source.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { parse as parseToml } from "@iarna/toml";
import { readAutomationPrograms } from "./support/automation-source.ts";
import { beforeNativeSmokeReleasePayloads } from "../../.x/support/compat/github/native-smoke-release-payload-successor.ts";

const source = readAutomationPrograms(".github", "workflows", "06-native-smoke.yml");
// The record names every folder as before the role folders.
const recorded = beforeRoleNames(source);
const record = JSON.parse(
  readFileSync(
    new URL("../_fixtures/tooling/native-smoke-release-payloads.json", import.meta.url),
    "utf8",
  ),
);

test("the native smoke successor preserves its complete predecessor and all host rows", () => {
  const restored = beforeNativeSmokeReleasePayloads(recorded);
  assert.equal(
    restored,
    recorded
      .replace(record.afterJob, record.beforeJob)
      .replace(record.afterMuslJob, record.beforeMuslJob)
      .replace(record.afterHostJob, record.beforeHostJob),
  );
  const current = parse(recorded);
  const before = parse(restored);
  const job = current.jobs["fresh-install-smoke"];
  const predecessor = before.jobs["fresh-install-smoke"];
  assert.deepEqual(job.strategy, predecessor.strategy);
  assert.equal(predecessor["timeout-minutes"], 45);
  assert.equal(
    job["timeout-minutes"],
    "${{ matrix.platform.target == 'darwin-x64' && matrix.node-version == '22' && 60 || 45 }}",
  );
  assert.equal(job["runs-on"], predecessor["runs-on"]);
  assert.deepEqual(job.env, {
    ...predecessor.env,
    VIZE_NATIVE_SMOKE_CARGO_TARGET:
      "${{ matrix.platform.target == 'darwin-x64' && 'x86_64-apple-darwin' || '' }}",
    CARGO_PROFILE_RELEASE_OPT_LEVEL: "${{ matrix.platform.target == 'darwin-x64' && '1' || '3' }}",
    CARGO_PROFILE_RELEASE_LTO: "off",
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16",
  });
  const build = job.steps.find((step: { name?: string }) => step.name === "Build @vizejs/native");
  assert.equal(build.run, "vp run --no-cache --filter './npm/native' build");
  const stage = job.steps.find(
    (step: { name?: string }) => step.name === "Stage the native vize executable",
  );
  assert.match(stage.run, /cargo_args=\(--locked --release -p vize --features legacy\)/u);
  assert.match(stage.run, /set -euo pipefail/u);
  assert.doesNotMatch(stage.run, /target\/ci\//u);
  const launcher = job.steps.find(
    (step: { name?: string }) => step.name === "Build the Windows content-mapper entry",
  );
  assert.equal(launcher.if, "${{ runner.os == 'Windows' && matrix.node-version != '22' }}");
  const unchanged = (steps: { name?: string }[]) =>
    steps.filter(
      (step) =>
        ![
          "Build @vizejs/native",
          "Stage the native vize executable",
          "Build the Windows content-mapper entry",
        ].includes(step.name ?? ""),
    );
  assert.deepEqual(unchanged(job.steps), unchanged(predecessor.steps));
  delete current.jobs["fresh-install-smoke"];
  delete before.jobs["fresh-install-smoke"];
  const musl = current.jobs["fresh-install-musl-smoke"];
  const originalMusl = before.jobs["fresh-install-musl-smoke"];
  assert.deepEqual(musl, {
    ...originalMusl,
    env: {
      ...originalMusl.env,
      CARGO_PROFILE_RELEASE_LTO: "off",
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16",
    },
  });
  delete current.jobs["fresh-install-musl-smoke"];
  delete before.jobs["fresh-install-musl-smoke"];
  for (const name of ["host-native-smoke", "selected-host-native-producer"]) {
    const host = current.jobs[name];
    assert.equal(
      host.env.VIZE_NATIVE_SMOKE_CARGO_TARGET,
      "${{ matrix.target == 'darwin-x64' && 'x86_64-apple-darwin' || '' }}",
    );
    const buildCli = host.steps.find((step: { name?: string }) => step.name === "Build CLI");
    assert.equal(
      buildCli.run,
      "cargo build --profile ci -p vize --features legacy " +
        "${{ env.VIZE_NATIVE_SMOKE_CARGO_TARGET && format('--target {0}', env.VIZE_NATIVE_SMOKE_CARGO_TARGET) || '' }}",
    );
  }
  // YAML aliases share the host environment and steps with the selected producer.
  const host = current.jobs["host-native-smoke"];
  delete host.env.VIZE_NATIVE_SMOKE_CARGO_TARGET;
  for (const name of ["Build CLI", "Smoke CLI"]) {
    const step = (step: { name?: string }) => step.name === name;
    host.steps.find(step).run = before.jobs["host-native-smoke"].steps.find(step).run;
  }
  assert.deepEqual(current, before);
});

test("fresh payload optimization stays scoped to each native smoke build budget", () => {
  const manifest = parseToml(
    readFileSync(new URL("../../Cargo.toml", import.meta.url), "utf8"),
  ) as { profile: Record<string, Record<string, unknown>> };
  const recipe = manifest.profile["ci-opt"];
  assert.equal(recipe.inherits, "release");
  assert.equal(manifest.profile.release["opt-level"], 3);
  for (const name of ["fresh-install-smoke", "fresh-install-musl-smoke"]) {
    const job = parse(source).jobs[name];
    assert.equal(job.env.CARGO_PROFILE_RELEASE_LTO, "off");
    assert.equal(
      job.env.CARGO_PROFILE_RELEASE_OPT_LEVEL,
      name === "fresh-install-smoke"
        ? "${{ matrix.platform.target == 'darwin-x64' && '1' || '3' }}"
        : undefined,
    );
    assert.equal(job.env.CARGO_PROFILE_RELEASE_CODEGEN_UNITS, String(recipe["codegen-units"]));
  }
  // Production releases retain their separate fat-LTO recipe.
  assert.equal(manifest.profile.release.lto, "fat");
  assert.equal(manifest.profile.release["codegen-units"], 1);
});

test("a failed native CLI build cannot stage an existing cached executable", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-failed-native-stage-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, "bin");
  mkdirSync(bin);
  mkdirSync(path.join(directory, "target/release"), { recursive: true });
  writeFileSync(path.join(directory, "target/release/vize"), "cached image\n");
  for (const command of ["cargo", "node"]) {
    const destination = path.join(bin, command);
    copyFileSync(
      new URL(`./support/native-smoke-release-payloads/${command}.sh.txt`, import.meta.url),
      destination,
    );
    chmodSync(destination, 0o755);
  }
  const marker = path.join(directory, "staged");
  const script = fileURLToPath(
    new URL(
      "../../.x/ci/workflows/06-native-smoke/scripts/stage-the-native-vize-executable.sh",
      import.meta.url,
    ),
  );
  const result = spawnSync("bash", [script], {
    cwd: directory,
    env: {
      ...process.env,
      PATH: bin + path.delimiter + process.env.PATH,
      VIZE_SMOKE_STAGE_MARKER: marker,
    },
    encoding: "utf8",
  });
  assert.ifError(result.error);
  assert.equal(result.status, 17, result.stderr);
  assert.equal(existsSync(marker), false);
});

test("Intel Mac native CLI smoke and staging use the explicit Cargo target directory", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-intel-native-stage-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = path.join(directory, "bin");
  mkdirSync(bin);
  const target = "x86_64-apple-darwin";
  const targetDirectory = path.join(directory, "target", target);
  mkdirSync(path.join(targetDirectory, "ci"), { recursive: true });
  const cli = path.join(targetDirectory, "ci", "vize");
  writeFileSync(cli, '#!/bin/bash\ntest "$1" = --version\n', { mode: 0o755 });
  writeFileSync(path.join(bin, "cargo"), '#!/bin/bash\nprintf "%s\\n" "$@" > cargo-args\n', {
    mode: 0o755,
  });
  writeFileSync(path.join(bin, "node"), '#!/bin/bash\nprintf "%s\\n" "$@" > staging-args\n', {
    mode: 0o755,
  });
  for (const script of ["smoke-cli.sh", "stage-the-native-vize-executable.sh"]) {
    const result = spawnSync(
      "bash",
      [
        fileURLToPath(
          new URL(`../../.x/ci/workflows/06-native-smoke/scripts/${script}`, import.meta.url),
        ),
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          PATH: bin + path.delimiter + process.env.PATH,
          VIZE_NATIVE_SMOKE_CARGO_TARGET: target,
        },
        encoding: "utf8",
      },
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(readFileSync(path.join(directory, "cargo-args"), "utf8").trimEnd().split("\n"), [
    "build",
    "--locked",
    "--release",
    "-p",
    "vize",
    "--features",
    "legacy",
    "--target",
    target,
  ]);
  assert.deepEqual(
    readFileSync(path.join(directory, "staging-args"), "utf8").trimEnd().split("\n").slice(1),
    ["stage-host", "ffi/node", `target/${target}/release/vize`, "cli/npm/vize"],
  );
});

test("native smoke custody refuses altered matrix, commands and unrelated workflow text", () => {
  for (const [from, to] of [
    ['node-version: ["22", "24"]', 'node-version: ["24"]'],
    ["matrix.node-version == '22' && 60 || 45", "60 || 45"],
    ["vp run --no-cache --filter './npm/native' build", "vp run --filter './npm/native' build"],
    ["cargo_args=(--locked --release -p vize", "cargo_args=(--locked --profile ci -p vize"],
    ["--runtime-checks --bun-runtime-checks", "--runtime-checks"],
    ["matrix.node-version != '22'", "matrix.node-version == '22'"],
    ['CARGO_PROFILE_RELEASE_LTO: "off"', 'CARGO_PROFILE_RELEASE_LTO: "thin"'],
    ['CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16"', 'CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "256"'],
  ]) {
    assert.ok(recorded.includes(from), from);
    assert.throws(() => beforeNativeSmokeReleasePayloads(recorded.replace(from, to)));
  }
  assert.throws(() => beforeNativeSmokeReleasePayloads(recorded + "# unreviewed\n"));
});
