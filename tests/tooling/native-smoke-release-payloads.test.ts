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
import { beforeNativeSmokeReleasePayloads } from "../../tools/support/compat/github/native-smoke-release-payload-successor.ts";

const source = readAutomationPrograms(".github", "workflows", "06-native-smoke.yml");
const record = JSON.parse(
  readFileSync(
    new URL("../_fixtures/tooling/native-smoke-release-payloads.json", import.meta.url),
    "utf8",
  ),
);

test("the native smoke successor preserves its complete predecessor and all host rows", () => {
  const restored = beforeNativeSmokeReleasePayloads(source);
  assert.equal(
    restored,
    source
      .replace(record.afterJob, record.beforeJob)
      .replace(record.afterMuslJob, record.beforeMuslJob)
      .replace(record.afterHostJob, record.beforeHostJob),
  );
  const current = parse(source);
  const before = parse(restored);
  const job = current.jobs["fresh-install-smoke"];
  const predecessor = before.jobs["fresh-install-smoke"];
  assert.deepEqual(job.strategy, predecessor.strategy);
  assert.equal(job["timeout-minutes"], predecessor["timeout-minutes"]);
  assert.equal(job["runs-on"], predecessor["runs-on"]);
  assert.deepEqual(job.env, {
    ...predecessor.env,
    CARGO_PROFILE_RELEASE_OPT_LEVEL: "${{ matrix.platform.target == 'darwin-x64' && '1' || '3' }}",
    CARGO_PROFILE_RELEASE_LTO: "off",
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16",
  });
  const build = job.steps.find((step: { name?: string }) => step.name === "Build @vizejs/native");
  assert.equal(build.run, "vp run --filter './npm/native' build");
  const stage = job.steps.find(
    (step: { name?: string }) => step.name === "Stage the native vize executable",
  );
  assert.match(stage.run, /cargo build --locked --release -p vize --features legacy/u);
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
    const buildCli = current.jobs[name].steps.find(
      (step: { name?: string }) => step.name === "Build CLI",
    );
    assert.equal(buildCli.run, "cargo build --profile ci -p vize --features legacy");
  }
  // YAML aliases share this step with the selected producer as well.
  current.jobs["host-native-smoke"].steps.find(
    (step: { name?: string }) => step.name === "Build CLI",
  ).run = "cargo build --profile ci -p vize";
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
      "../../tools/ci/workflows/06-native-smoke/scripts/stage-the-native-vize-executable.sh",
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

test("native smoke custody refuses altered matrix, commands and unrelated workflow text", () => {
  for (const [from, to] of [
    ['node-version: ["22", "24"]', 'node-version: ["24"]'],
    ["cargo build --locked --release -p vize", "cargo build --locked --profile ci -p vize"],
    ["--runtime-checks --bun-runtime-checks", "--runtime-checks"],
    ["matrix.node-version != '22'", "matrix.node-version == '22'"],
    ['CARGO_PROFILE_RELEASE_LTO: "off"', 'CARGO_PROFILE_RELEASE_LTO: "thin"'],
    ['CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16"', 'CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "256"'],
  ]) {
    assert.ok(source.includes(from), from);
    assert.throws(() => beforeNativeSmokeReleasePayloads(source.replace(from, to)));
  }
  assert.throws(() => beforeNativeSmokeReleasePayloads(source + "# unreviewed\n"));
});
