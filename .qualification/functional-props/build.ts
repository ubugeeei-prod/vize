/** Draft normal-CLI build driver; no workflow dispatch or observer injection. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareBuildEnvironment } from "./build-environment.ts";
import { admitCargoOutput, guardedCapture, mainCompilerInvocation } from "./build-capture.ts";
import { OBSERVER_ACTION_SOURCE, observerBudget } from "./observer.ts";
import {
  prepareObservedBuildProduct,
  retainObservedBuildProduct,
  linkObservedBuildProduct,
} from "./observed-build-product.ts";
import type { ObservedBuildProduct } from "./observed-build-product.ts";
import { readSourceBindings } from "./source-bindings.ts";
import { readSdkSnapshot } from "./sdk-provider.ts";
import {
  ROOT,
  array,
  env,
  fatalUtf8,
  object,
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
export async function main(): Promise<void> {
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
  const budget = observerBudget();
  assert.equal(path.resolve(env("EVIDENCE_ROOT")), budget.roots.build);
  assert.equal(budget.profile, profile);
  const contextFile = path.join(out, "build-observer-context.json");
  save(contextFile, {
    actionSource: OBSERVER_ACTION_SOURCE,
    budget,
    budgetFile: path.join(budget.roots.budget, "budget.json"),
    budgetSha256: digest(path.join(budget.roots.budget, "budget.json")),
    moduleSha256: Object.fromEntries(
      [
        "observer.ts",
        "protocol.ts",
        "../../.github/actions/qualify-normal-observer/budget.ts",
        "../../.github/actions/qualify-normal-observer/command.ts",
        "../../.github/actions/qualify-normal-observer/owned-process-group.ts",
      ].map((file) => [file, digest(path.join(ROOT, file))]),
    ),
    performanceEvidence: false,
  });
  const observerContext = { path: contextFile, sha256: digest(contextFile) };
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
    // Cargo -vv adds build-script text to the JSON stdout stream. One -v
    // retains compiler command lines on stderr without that extra transcript.
    args.push("--message-format=json-render-diagnostics", "--verbose");
    const childEnv: NodeJS.ProcessEnv = {
      ...prepared.environment,
      CARGO_TARGET_DIR: target,
      VIZE_RELEASE_VERSION: version,
    };
    const product = prepareObservedBuildProduct(
      target,
      profile,
      path.join(out, `build-${role}-candidate`),
    );
    save(path.join(product.directory, "source-context.json"), {
      role,
      sourceSha: expected,
      profile,
      target,
      sourceBindingsSha256: bindings.sha256,
      compilerAdmission: false,
      abiAdmission: false,
      productAdmission: false,
    });
    const observation: { result: ObservedBuildProduct | null } = { result: null };
    const build = await guardedCapture(
      ["cargo", ...args],
      source,
      childEnv,
      path.join(out, `build-${role}`),
      budget,
      1800000,
      () => {
        observation.result = retainObservedBuildProduct(product, budget.captureDeadlineMs);
      },
    );
    const records = admitCargoOutput(build.stdout, build.stderr);
    const guardedCommands: Record<string, unknown> = {
      build: { processReceipt: build.processReceipt, outcome: build.outcome },
    };
    const metadata = async (label: string, executable: string, argv: string[]): Promise<string> => {
      assert.equal(guardedCommands[label], undefined, "one guarded metadata outcome per label");
      const captured = await guardedCapture(
        [executable, ...argv],
        source,
        childEnv,
        path.join(out, `metadata-${role}-${label}`),
        budget,
        60000,
      );
      guardedCommands[label] = {
        processReceipt: captured.processReceipt,
        outcome: captured.outcome,
      };
      return fatalUtf8(captured.stdout).trim();
    };
    const compilerInvocation = mainCompilerInvocation(
      fatalUtf8(fs.readFileSync(path.join(out, `build-${role}.stderr`))),
      profile,
    );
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
    assert.equal(executable, product.expectedPath);
    const glibcCommand = ["tools/ci/commands/github/verify-glibc-symbols.ts", executable];
    const glibc =
      profile === "release"
        ? {
            command: ["node", ...glibcCommand],
            status: 0,
            stdout: await metadata("glibc", "node", glibcCommand),
            verifierSha256: digest(path.join(source, glibcCommand[0]!)),
          }
        : null;
    const binary = path.join(out, `${role}-vize`);
    if (build.observationFailure) throw build.observationFailure.error;
    linkObservedBuildProduct(product, observation.result, binary);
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
      observedBuildProduct: {
        path: product.receiptPath,
        sha256: digest(product.receiptPath),
        expectedPath: product.expectedPath,
        candidatePath: product.candidatePath,
        compilerAdmission: false,
        abiAdmission: false,
        productAdmission: false,
      },
      mainCompilerInvocation: compilerInvocation,
      rustc: await metadata("rustc", "rustc", ["-Vv"]),
      cargo: await metadata("cargo", "cargo", ["--version"]),
      zig: profile === "release" ? await metadata("zig", "zig", ["version"]) : null,
      cargoZigbuild:
        profile === "release"
          ? await metadata("cargo-zigbuild", "cargo-zigbuild", ["--version"])
          : null,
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
      observerContext,
      guardedCommands,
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
    assert.deepEqual(
      Object.keys(guardedCommands).sort(),
      (profile === "release"
        ? ["build", "glibc", "rustc", "cargo", "zig", "cargo-zigbuild"]
        : ["build", "rustc", "cargo"]
      ).sort(),
      "all actual build and metadata calls require admitted guarded outcomes",
    );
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
    buildCaptureDriverSha256: digest(path.join(ROOT, "build-capture.ts")),
    observedBuildProductDriverSha256: digest(path.join(ROOT, "observed-build-product.ts")),
    buildEnvironmentDriverSha256: digest(path.join(ROOT, "build-environment.ts")),
    observerContext,
    roles: receipts,
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
