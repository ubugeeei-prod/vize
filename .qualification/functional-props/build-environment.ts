/** Effective build controls: no opaque compiler/linker configuration is admitted. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { env, object, readJson, save, sha } from "./protocol.ts";

const controlled =
  /^(?:RUSTC(?:_|$)|RUSTDOC(?:_|FLAGS$|$)|RUSTFLAGS$|CARGO_ENCODED_RUST(?:DOC)?FLAGS$|CARGO_PROFILE_|CARGO_INCREMENTAL$|CARGO_TARGET_.*(?:RUSTFLAGS|LINKER|RUNNER)$|CARGO_BUILD_(?:RUST|TARGET)|(?:CC|CXX|LD|AR|AS|CFLAGS|CXXFLAGS|CPPFLAGS|LDFLAGS|ARFLAGS)(?:_|$)|(?:HOST|TARGET)_(?:CC|CXX|LD|AR|AS|CFLAGS|CXXFLAGS|CPPFLAGS|LDFLAGS|ARFLAGS)(?:_|$)|(?:.*_)(?:CC|CXX|LD|AR|AS|CFLAGS|CXXFLAGS|CPPFLAGS|LDFLAGS|ARFLAGS)$|CMAKE_.*(?:COMPILER|LINKER|FLAGS)|LD_PRELOAD$|DYLD_|SCCACHE|LLVM_PROFILE|GCOV)/u;
export function compilerVariables(environment: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(environment)
      .filter(([key, value]) => controlled.test(key) && value !== undefined)
      .map(([key, value]) => [key, value!]),
  );
}
export function assertNormalCompilerEnvironment(environment: NodeJS.ProcessEnv): void {
  for (const [key, value] of Object.entries(compilerVariables(environment))) {
    // The pinned dtolnay action sets exactly this value; release source profiles
    // independently require incremental=false. Every other value remains refused.
    if (key === "CARGO_INCREMENTAL" && value === "0") continue;
    assert.ok(!value, `uncontrolled compiler/linker environment: ${key}`);
  }
}
export interface ConfigIdentity {
  path: string;
  bytes: number;
  sha256: string;
}
export function effectiveCargoConfigs(
  sources: string[],
  home: string,
  cargoHome?: string,
): ConfigIdentity[] {
  const candidates = new Set<string>();
  for (const source of sources) {
    let directory = path.resolve(source);
    while (true) {
      for (const name of ["config", "config.toml"])
        candidates.add(path.join(directory, ".cargo", name));
      const parent = path.dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  }
  for (const name of ["config", "config.toml"])
    candidates.add(path.join(cargoHome ?? path.join(home, ".cargo"), name));
  return [...candidates]
    .filter((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    .sort()
    .map((file) => {
      const bytes = fs.readFileSync(file);
      return { path: fs.realpathSync(file), bytes: bytes.length, sha256: sha(bytes) };
    });
}
export function prepareBuildEnvironment(
  pair: string,
  output: string,
  inspectOnly: boolean,
): { environment: NodeJS.ProcessEnv; receipt: unknown } {
  for (const name of ["CARGO_HOME", "RUSTUP_HOME"])
    if (process.env[name])
      assert.ok(
        path.isAbsolute(process.env[name]!),
        `${name} must be absolute for unambiguous configuration discovery`,
      );
  const variables = compilerVariables(process.env);
  const configs = effectiveCargoConfigs(
    [path.join(pair, "base"), path.join(pair, "head")],
    env("HOME"),
    process.env.CARGO_HOME,
  );
  const allowed = [
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "TERM",
    "SHELL",
    "TMPDIR",
    "TMP",
    "TEMP",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "RUSTUP_TOOLCHAIN",
    "CARGO_BUILD_JOBS",
    "CARGO_INCREMENTAL",
    "CARGO_NET_GIT_FETCH_WITH_CLI",
    "CARGO_NET_OFFLINE",
    "CARGO_HTTP_MULTIPLEXING",
    "CARGO_HTTP_TIMEOUT",
  ];
  const environment: NodeJS.ProcessEnv = Object.fromEntries(
    allowed.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]]),
  );
  assert.equal(environment.HOME, env("HOME"));
  const receipt = {
    compilerAndLinkerEnvironment: variables,
    incrementalPolicy: {
      acceptedNonemptyValue: "0",
      action: "dtolnay/rust-toolchain@d1031067263f94b142dd6c0ce24c5eb9d02d52a0",
      actionBlob: "744b29c21b56922b6a180c476be09dc511fbe716",
      sourceProfileLaw: "build.ts authenticates profile.release incremental = false on both sides",
    },
    inheritedAllowlistedEnvironment: environment,
    effectiveCargoConfigs: configs,
    configurationPolicySha256: process.env.BUILD_CONFIG_POLICY_SHA256 ?? null,
    inspectOnly,
    qualification: false,
  };
  save(path.join(output, "build-environment.json"), receipt);
  if (inspectOnly) return { environment, receipt };
  assertNormalCompilerEnvironment(process.env);
  if (configs.length) {
    const file = env("BUILD_CONFIG_POLICY"),
      bytes = fs.readFileSync(file);
    assert.equal(sha(bytes), env("BUILD_CONFIG_POLICY_SHA256"));
    const policy = object(readJson(file));
    assert.equal(policy.schema, 1);
    assert.equal(policy.reviewed, true);
    assert.deepEqual(policy.sources, { base: env("BASE_SHA"), head: env("HEAD_SHA") });
    assert.deepEqual(
      policy.configs,
      configs,
      "effective Cargo configs differ from independently reviewed exact hashes",
    );
    save(path.join(output, "reviewed-build-config-policy.json"), policy);
  }
  return { environment, receipt };
}
export function assertNoCompilerInstrumentation(stderr: string): void {
  assert.doesNotMatch(
    stderr,
    /(?:-C\s*|--codegen(?:=|\s+))(?:instrument-coverage|profile-generate)|-Z\s*(?:instrument-coverage|profile|self-profile)|--cfg(?:=|\s+)[`'" ]*feature[=\\" ]+profiling/u,
  );
}
