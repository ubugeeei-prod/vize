/** Draft normal-CLI build driver; no workflow dispatch or observer injection. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareBuildEnvironment, assertNoCompilerInstrumentation } from "./build-environment.ts";
import { readSourceBindings } from "./source-bindings.ts";
import { readSdkSnapshot } from "./sdk-provider.ts";
import {
  ROOT,
  array,
  env,
  object,
  parseJson,
  readJson,
  roles,
  save,
  sha,
  string,
} from "./protocol.ts";

export function matchingCliVersion(pair: string): string {
  const cliVersion = (source: string): string =>
    string(object(readJson(path.join(source, "npm/cli/package.json"))).version);
  const version = cliVersion(path.join(pair, "base"));
  assert.equal(cliVersion(path.join(pair, "head")), version, "both owning CLI versions must match");
  assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+].*)?$/u);
  return version;
}
export function main(): void {
  const pair = path.resolve(env("SOURCE_PAIR_ROOT")),
    profile = env("BENCH_PROFILE");
  assert.ok(profile === "ci-opt" || profile === "release");
  const bindings = readSourceBindings();
  assert.equal(env("BASE_SHA"), bindings.sources.base);
  assert.equal(env("HEAD_SHA"), bindings.sources.head);
  const home = env("HOME"),
    out = path.join(path.resolve(env("EVIDENCE_ROOT")), profile);
  assert.ok(!fs.existsSync(out), "refuse to overwrite receipts");
  fs.mkdirSync(out, { recursive: true });
  const prepared = prepareBuildEnvironment(pair, out, process.argv.includes("--inspect"));
  if (process.argv.includes("--inspect")) return;
  const run = (executable: string, args: string[], cwd = pair): string =>
    execFileSync(executable, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  const digest = (file: string): string => sha(fs.readFileSync(file));
  const version = matchingCliVersion(pair);
  const receipts: Record<string, unknown> = {};
  for (const role of roles) {
    const source = path.join(pair, role),
      expected = env(role.toUpperCase() + "_SHA");
    const sdk = readSdkSnapshot(source, expected);
    assert.deepEqual(sdk.identity, bindings.sdkProviders[role]);
    assert.equal(run("git", ["rev-parse", "HEAD"], source), expected);
    assert.equal(run("git", ["status", "--porcelain", "--untracked-files=no"], source), "");
    const manifestText = fs.readFileSync(path.join(source, "Cargo.toml"), "utf8");
    const releaseText = manifestText.split("[profile.release]\n")[1]?.split(/\n\[/u)[0];
    assert.ok(releaseText);
    for (const line of [
      "opt-level = 3",
      'lto = "fat"',
      "codegen-units = 1",
      "debug-assertions = false",
      "incremental = false",
    ])
      assert.ok(releaseText.split("\n").includes(line));
    const target = path.join(
      env("RUNNER_TEMP"),
      `functional-cli-${env("GITHUB_RUN_ID")}-${profile}-${role}`,
    );
    assert.ok(!fs.existsSync(target), "fresh independent target required");
    const args =
      profile === "release"
        ? [
            "zigbuild",
            "--locked",
            "--release",
            "-p",
            "vize",
            "--target",
            "x86_64-unknown-linux-gnu.2.17",
            "--config",
            'profile.release.lto="fat"',
            "--config",
            "profile.release.codegen-units=1",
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
    args.push("--message-format=json-render-diagnostics", "--verbose", "--verbose");
    const childEnv: NodeJS.ProcessEnv = {
      ...prepared.environment,
      CARGO_TARGET_DIR: target,
      VIZE_RELEASE_VERSION: version,
    };
    const stdoutPath = path.join(out, `build-${role}.jsonl`),
      stderrPath = path.join(out, `build-${role}.stderr`);
    const stdout = fs.openSync(stdoutPath, "wx"),
      stderr = fs.openSync(stderrPath, "wx");
    let status: ReturnType<typeof spawnSync>;
    try {
      status = spawnSync("cargo", args, {
        cwd: source,
        env: childEnv,
        stdio: ["ignore", stdout, stderr],
      });
    } finally {
      fs.closeSync(stdout);
      fs.closeSync(stderr);
    }
    assert.equal(status.error, undefined);
    assert.equal(status.signal, null);
    assert.equal(status.status, 0, `build failed; preserve ${stderrPath}`);
    assertNoCompilerInstrumentation(fs.readFileSync(stderrPath, "utf8"));
    const records = fs
      .readFileSync(stdoutPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => object(parseJson(line)));
    const artifacts = records.filter(
      (row) =>
        row.reason === "compiler-artifact" &&
        object(row.target).name === "vize" &&
        array(object(row.target).kind).includes("bin"),
    );
    assert.equal(artifacts.length, 1);
    const artifact = artifacts[0]!;
    assert.equal(artifact.fresh, false);
    assert.deepEqual(array(artifact.features).map(string).sort(), ["default", "glyph", "maestro"]);
    assert.equal(object(artifact.profile).debug_assertions, false);
    assert.equal(object(artifact.profile).test, false);
    assert.equal(object(artifact.profile).opt_level, "3");
    const executable = string(artifact.executable);
    assert.equal(
      executable,
      path.join(
        target,
        profile === "release" ? "x86_64-unknown-linux-gnu/release/vize" : "ci-opt/vize",
      ),
    );
    const glibcCommand = ["tools/ci/commands/github/verify-glibc-symbols.ts", executable];
    const glibc =
      profile === "release"
        ? {
            command: ["node", ...glibcCommand],
            status: 0,
            stdout: run("node", glibcCommand, source),
            verifierSha256: digest(path.join(source, glibcCommand[0]!)),
          }
        : null;
    const binary = path.join(out, `${role}-vize`);
    fs.copyFileSync(executable, binary);
    assert.equal(run("git", ["rev-parse", "HEAD"], source), expected);
    assert.equal(run("git", ["status", "--porcelain", "--untracked-files=no"], source), "");
    const cargoConfig = path.join(os.homedir(), ".cargo/config.toml");
    receipts[role] = {
      sourceSha: expected,
      sdkProvider: sdk.identity,
      treeSha: run("git", ["rev-parse", "HEAD^{tree}"], source),
      sourceRoot: source,
      targetDir: target,
      targetStartedEmpty: true,
      preservedHome: home,
      binary,
      binarySha256: digest(binary),
      binaryBytes: fs.statSync(binary).size,
      defaultAllocator: "normal CLI mimalloc::MiMalloc; default features, no observer/profiling",
      profile,
      releaseVersion: version,
      releaseVersionAuthority: "npm/cli/package.json (both source sides equal)",
      command: ["cargo", ...args],
      cargoArtifact: artifact,
      rustc: run("rustc", ["-Vv"]),
      cargo: run("cargo", ["--version"]),
      zig: profile === "release" ? run("zig", ["version"]) : null,
      cargoZigbuild: profile === "release" ? run("cargo", ["zigbuild", "--version"]) : null,
      glibcVerification: glibc,
      manifests: Object.fromEntries(
        ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"].map((file) => [
          file,
          fs.existsSync(path.join(source, file)) ? digest(path.join(source, file)) : null,
        ]),
      ),
      manifestText,
      userCargoConfigSha256: fs.existsSync(cargoConfig) ? digest(cargoConfig) : null,
      sourceMainSha256: digest(path.join(source, "crates/vize/src/main.rs")),
      effectiveBuildEnvironment: prepared.receipt,
      compilerEnvironment: Object.fromEntries(
        [
          "RUSTC",
          "RUSTC_WRAPPER",
          "RUSTC_WORKSPACE_WRAPPER",
          "RUSTFLAGS",
          "RUSTUP_TOOLCHAIN",
          "CARGO_ENCODED_RUSTFLAGS",
          "CARGO_BUILD_TARGET",
          "CARGO_BUILD_JOBS",
          "CARGO_INCREMENTAL",
          "CARGO_TARGET_DIR",
          "VIZE_RELEASE_VERSION",
        ].map((key) => [key, childEnv[key] ?? null]),
      ),
    };
    save(path.join(out, `build-${role}.json`), receipts[role]);
  }
  assert.equal(env("HOME"), home);
  save(path.join(out, "builds.json"), {
    draftProtocol: "functional-props-14306-normal-cli-20261203",
    profile,
    sourceBindingsSha256: bindings.sha256,
    sdkProviderDriverSha256: digest(path.join(ROOT, "sdk-provider.ts")),
    sourceBindingsDriverSha256: digest(path.join(ROOT, "source-bindings.ts")),
    buildDriverSha256: digest(path.join(ROOT, "build.ts")),
    buildEnvironmentDriverSha256: digest(path.join(ROOT, "build-environment.ts")),
    roles: receipts,
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
