/** Fresh normal CLI builds, with no observer injection or profiling features. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd(),
  profile = process.env.BENCH_PROFILE;
assert.ok(profile === "release" || profile === "ci-opt");
const out = join(root, "tsrx-cli-evidence");
assert.ok(!existsSync(out));
mkdirSync(out);
const run = (command: string, args: string[], cwd = root): string =>
  execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const digest = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const write = (name: string, value: unknown): void => {
  writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
};
const json = (text: string): unknown => JSON.parse(text);
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const stringArray = (value: unknown): value is string[] =>
  array(value) && value.every((item) => typeof item === "string");
const versionOf = (source: string): string => {
  const pkg = json(readFileSync(join(source, "npm/cli/package.json"), "utf8"));
  assert.ok(record(pkg));
  const version = pkg.version;
  assert.ok(typeof version === "string");
  assert.match(version, /^\d+\.\d+\.\d+(?:[-+].+)?$/u);
  return version;
};
const version = versionOf(join(root, "base"));
const receipts: Record<string, unknown> = {};
for (const side of ["base", "head"] as const) {
  const source = join(root, side),
    expected = process.env[side.toUpperCase() + "_SHA"];
  assert.equal(run("git", ["rev-parse", "HEAD"], source), expected);
  assert.equal(run("git", ["status", "--porcelain", "--untracked-files=no"], source), "");
  assert.equal(versionOf(source), version);
  const target = join(
    process.env.RUNNER_TEMP!,
    `tsrx-cli-${process.env.GITHUB_RUN_ID}-${profile}-${side}`,
  );
  assert.ok(!existsSync(target), "fresh independent target required");
  const args: string[] =
    profile === "release"
      ? [
          "zigbuild",
          "--locked",
          "--release",
          "-p",
          "vize",
          "--target",
          "x86_64-unknown-linux-gnu.2.17",
        ]
      : [
          "build",
          "--locked",
          "--profile",
          "ci-opt",
          "-p",
          "vize",
          "--config",
          'profile.ci-opt.inherits="release"',
          "--config",
          'profile.ci-opt.lto="thin"',
          "--config",
          "profile.ci-opt.codegen-units=16",
          "--config",
          'profile.ci-opt.package.vize.strip="symbols"',
        ];
  args.push("--message-format=json-render-diagnostics");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CARGO_TARGET_DIR: target,
    VIZE_RELEASE_VERSION: version,
  };
  const stdoutPath = join(out, `build-${side}.jsonl`),
    stderrPath = join(out, `build-${side}.stderr`);
  const stdout = openSync(stdoutPath, "w"),
    stderr = openSync(stderrPath, "w");
  let status: number | null = null;
  try {
    const result: SpawnSyncReturns<Buffer> = spawnSync("cargo", args, {
      cwd: source,
      env,
      stdio: ["ignore", stdout, stderr],
      timeout: 40 * 60_000,
    });
    status = result.status;
    assert.equal(result.error, undefined);
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  assert.equal(status, 0, `Cargo failed; inspect ${stderrPath}`);
  const records = readFileSync(stdoutPath, "utf8").split("\n").filter(Boolean).map(json);
  const artifacts = records.flatMap((value) =>
    record(value) &&
    value.reason === "compiler-artifact" &&
    record(value.target) &&
    value.target.name === "vize" &&
    stringArray(value.target.kind) &&
    value.target.kind.includes("bin")
      ? [value]
      : [],
  );
  assert.equal(artifacts.length, 1);
  const artifact = artifacts[0]!;
  assert.equal(artifact.fresh, false);
  assert.ok(stringArray(artifact.features));
  assert.deepEqual([...artifact.features].sort(), ["default", "glyph", "maestro"]);
  assert.ok(record(artifact.profile));
  assert.equal(artifact.profile.debug_assertions, false);
  assert.equal(artifact.profile.test, false);
  assert.ok(typeof artifact.executable === "string");
  const executable = resolve(artifact.executable);
  assert.equal(
    executable,
    join(target, profile === "release" ? "x86_64-unknown-linux-gnu/release/vize" : "ci-opt/vize"),
  );
  const glibc =
    profile === "release"
      ? run("node", ["tools/ci/commands/github/verify-glibc-symbols.ts", executable], source)
      : null;
  const binary = join(out, `${side}-vize`),
    info = statSync(executable);
  copyFileSync(executable, binary);
  chmodSync(binary, info.mode & 0o777);
  utimesSync(binary, info.atime, info.mtime);
  assert.equal(run("git", ["rev-parse", "HEAD"], source), expected);
  assert.equal(run("git", ["status", "--porcelain", "--untracked-files=no"], source), "");
  const cargoConfig = join(homedir(), ".cargo/config.toml");
  receipts[side] = {
    sourceSha: expected,
    treeSha: run("git", ["rev-parse", "HEAD^{tree}"], source),
    sourceRoot: source,
    targetDir: target,
    targetStartedEmpty: true,
    binary,
    binarySha256: digest(binary),
    binaryBytes: statSync(binary).size,
    defaultAllocator: "normal CLI mimalloc::MiMalloc; no profiling feature or observer injection",
    profile,
    releaseVersion: version,
    command: ["cargo", ...args],
    cargoArtifact: artifact,
    rustc: run("rustc", ["-Vv"]),
    cargo: run("cargo", ["--version"]),
    zig: profile === "release" ? run("zig", ["version"]) : null,
    cargoZigbuild: profile === "release" ? run("cargo", ["zigbuild", "--version"]) : null,
    glibcVerification: glibc,
    manifests: Object.fromEntries(
      ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"].map((name) => [
        name,
        existsSync(join(source, name)) ? digest(join(source, name)) : null,
      ]),
    ),
    manifestText: readFileSync(join(source, "Cargo.toml"), "utf8"),
    userCargoConfigSha256: existsSync(cargoConfig) ? digest(cargoConfig) : null,
    compilerEnvironment: Object.fromEntries(
      [
        "RUSTC",
        "RUSTC_WRAPPER",
        "RUSTC_WORKSPACE_WRAPPER",
        "RUSTFLAGS",
        "RUSTUP_TOOLCHAIN",
        "CARGO_ENCODED_RUSTFLAGS",
        "CARGO_TARGET_DIR",
        "CARGO_BUILD_TARGET",
        "CARGO_BUILD_JOBS",
        "CARGO_INCREMENTAL",
        "CARGO_PROFILE_RELEASE_LTO",
        "CARGO_PROFILE_RELEASE_CODEGEN_UNITS",
        "CARGO_PROFILE_RELEASE_STRIP",
        "CARGO_PROFILE_CI_OPT_LTO",
        "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS",
        "VIZE_RELEASE_VERSION",
      ].map((key) => [key, env[key] ?? null]),
    ),
    sourceMainSha256: digest(join(source, "crates/vize/src/main.rs")),
  };
  write(`build-${side}.json`, receipts[side]);
}
execFileSync("sync");
write("builds.json", {
  driverSha: process.env.DRIVER_SHA,
  profile,
  buildDriverSha256: digest(new URL(import.meta.url).pathname),
  roles: receipts,
});
