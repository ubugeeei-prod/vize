import assert from "node:assert/strict";
import { validateCiBuild } from "./formatter-history-ci-build.mjs";
import { execFileSync, type SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  type NativeHistoryToolchain,
  validateNativeHistoryToolchain,
} from "./formatter-history-toolchain.mts";
import { rustRoots } from "../../../tools/support/repository-layout.ts";

interface CargoArtifact extends Record<string, unknown> {
  target: { name: string; kind: string[]; src_path?: unknown };
  profile: { test: boolean; [key: string]: unknown };
  features: string[];
  filenames: string[];
}

type BuildEnvironment = Record<string, string | null>;
type BeforeBuild = {
  source: ReturnType<typeof nativeHistorySource>;
  environment: BuildEnvironment;
};
type BeforeRealToolchainBuild = BeforeBuild & {
  version: 2;
  toolchain: NativeHistoryToolchain;
  buildEnvironment: NodeJS.ProcessEnv;
};

function assertRecord(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
function assertStrings(value: unknown): asserts value is string[] {
  assert(Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string"));
}
function assertArtifact(value: Record<string, unknown>): asserts value is CargoArtifact {
  assertRecord(value.target);
  assert.equal(typeof value.target.name, "string");
  assertStrings(value.target.kind);
  assertRecord(value.profile);
  assert.equal(typeof value.profile.test, "boolean");
  assertStrings(value.features);
  assertStrings(value.filenames);
}

// Only the captured Linux Actions dev build uses this override. Retain useful
// source backtraces without embedding full type/variable DWARF.
export const nativeHistoryCargoOptions = Object.freeze([
  "--message-format=json-render-diagnostics",
  "--locked",
  "--config",
  'profile.dev.debug="line-tables-only"',
]);
export function validateNativeHistoryProfile(profile: unknown) {
  assertRecord(profile);
  assert.equal(profile.test, false);
  assert.equal(profile.opt_level, "0");
  assert.equal(profile.debuginfo, "line-tables-only");
  assert.equal(profile.debug_assertions, true);
  assert.equal(profile.overflow_checks, true);
}

export const nativeHistoryDirectory = (nativeDir: string) =>
  path.join(nativeDir, ".artifacts/native/formatter-history");
export const nativeHistoryReceipt = (nativeDir: string) =>
  path.join(nativeHistoryDirectory(nativeDir), "build-receipt.json");
export const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const bytes = (value: Buffer) => ({ base64: value.toString("base64"), sha256: hash(value) });

const buildEnvironmentKeys = [
  "CARGO",
  "CARGO_TARGET_DIR",
  "CARGO_BUILD_TARGET",
  "CARGO_BUILD_JOBS",
  "RUSTFLAGS",
  "CARGO_ENCODED_RUSTFLAGS",
  "CC",
  "CXX",
  "SDKROOT",
];
export function nativeHistoryBuildEnvironment(environment = globalThis.process.env) {
  return Object.fromEntries(buildEnvironmentKeys.map((key) => [key, environment[key] ?? null]));
}
export function validateNativeHistoryEnvironment(environment: unknown) {
  assertRecord(environment);
  assert.deepEqual(Object.keys(environment), ["before", "after"]);
  for (const observed of [environment.before, environment.after]) {
    assertRecord(observed);
    assert.deepEqual(Object.keys(observed), buildEnvironmentKeys);
    for (const value of Object.values(observed))
      assert(value === null || typeof value === "string");
  }
  assert.deepEqual(
    environment.after,
    environment.before,
    "build environment changed during the actual build",
  );
  return environment;
}
function cargoVersion() {
  return execFileSync(globalThis.process.env.CARGO ?? "cargo", ["-V"]).toString();
}

export function napiToolchain(nativeDir: string) {
  const entry = createRequire(path.join(nativeDir, "package.json")).resolve("@napi-rs/cli");
  const packageRoot = path.resolve(path.dirname(entry), "..");
  const metadata: unknown = JSON.parse(
    fs.readFileSync(path.join(packageRoot, "package.json"), "utf8"),
  );
  assertRecord(metadata);
  assert(typeof metadata.version === "string");
  return {
    version: metadata.version,
    cliSha256: hash(fs.readFileSync(path.join(packageRoot, "dist/cli.js"))),
  };
}

export function nativeHistorySource(nativeDir: string) {
  const root = path.resolve(nativeDir, "../..");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const workingDiff = git("diff", "--binary", "HEAD");
  assert.equal(workingDiff.length, 0, "public native capture requires committed clean source");
  const untracked = git(
    "ls-files",
    "--others",
    "--exclude-standard",
    "--",
    ...rustRoots,
    "npm/native",
    "npm/builder/vite/src",
    "tests/differential",
    "tests/_fixtures/differential/formatter-history",
  );
  assert.equal(untracked.length, 0, "untracked native observer/source cannot qualify");
  return {
    head: git("rev-parse", "HEAD").toString().trim(),
    tree: git("rev-parse", "HEAD^{tree}").toString().trim(),
    workingDiff: hash(workingDiff),
    cargoLock: hash(fs.readFileSync(path.join(root, "Cargo.lock"))),
    pnpmLock: hash(fs.readFileSync(path.join(root, "pnpm-lock.yaml"))),
    vitrineSourceTree: git("rev-parse", "HEAD:crates/vize_vitrine/src").toString().trim(),
    glyphSourceTree: git("rev-parse", "HEAD:crates/vize_glyph/src").toString().trim(),
  };
}

export function emittedNativeArtifact(stdout: Buffer) {
  const messages = stdout
    .toString()
    .split("\n")
    .flatMap((line) => {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return [];
      }
      assertRecord(message);
      return [message];
    });
  const finished = messages.filter(({ reason }) => reason === "build-finished");
  assert.equal(finished.length, 1, "missing genuine Cargo completion");
  assert.equal(finished[0].success, true);
  const artifacts = messages.filter(({ reason, target }) => {
    if (reason !== "compiler-artifact" || target === null || target === undefined) return false;
    assertRecord(target);
    if (target.name !== "vize_vitrine") return false;
    assertStrings(target.kind);
    return target.kind.includes("cdylib");
  });
  assert.equal(artifacts.length, 1, "ambiguous or absent actual native artifact");
  const artifact = artifacts[0];
  assertArtifact(artifact);
  assert.equal(artifact.profile.test, false);
  assert(artifact.features.includes("napi") && artifact.features.includes("legacy"));
  const candidates = artifact.filenames.filter((file) => /\.(so|dylib|dll)$/.test(file));
  assert.equal(candidates.length, 1, "absent emitted shared library");
  return { cargo: artifact, filename: candidates[0] };
}

export function captureNativeHistoryBuild(
  nativeDir: string,
  before: BeforeBuild | BeforeRealToolchainBuild | null,
  command: string[],
  result: SpawnSyncReturns<Buffer>,
) {
  const directory = nativeHistoryDirectory(nativeDir);
  fs.mkdirSync(directory, { recursive: true });
  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(directory, "cargo.stdout.bin"), stdout);
  fs.writeFileSync(path.join(directory, "cargo.stderr.bin"), stderr);
  const process = {
    command,
    stdout: bytes(stdout),
    stderr: bytes(stderr),
    exitStatus: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  };
  fs.writeFileSync(path.join(directory, "build-process.json"), JSON.stringify(process));
  assert.equal(process.exitStatus, 0);
  assert.equal(process.signal, null);
  assert.equal(process.error, null);
  validateNativeHistoryCommand(nativeDir, command);
  assert(before !== null);
  if ("version" in before) {
    assert.equal(before.version, 2);
    assert.deepEqual(
      {
        CARGO: before.buildEnvironment.CARGO,
        RUSTC: before.buildEnvironment.RUSTC,
        PATH: before.buildEnvironment.PATH,
      },
      before.toolchain.buildEnvironment,
    );
  }
  assert.deepEqual(
    nativeHistorySource(nativeDir),
    before.source,
    "source changed during native build",
  );
  const environment = validateNativeHistoryEnvironment({
    before: before.environment,
    after: nativeHistoryBuildEnvironment(
      "version" in before ? before.buildEnvironment : globalThis.process.env,
    ),
  });
  const realToolchain =
    "version" in before
      ? validateNativeHistoryToolchain(nativeDir, before.toolchain, "producer-after-build")
      : null;
  const emitted = emittedNativeArtifact(stdout);
  validateNativeHistoryProfile(emitted.cargo.profile);
  assert(typeof emitted.cargo.target.src_path === "string");
  const generated = fs
    .readdirSync(path.join(nativeDir, ".artifacts/native"))
    .filter((name) => name.startsWith("vize-vitrine.") && name.endsWith(".node"));
  assert.equal(generated.length, 1);
  assert.equal(
    fs.realpathSync(emitted.cargo.target.src_path),
    fs.realpathSync(path.join(nativeDir, "../../crates/vize_vitrine/src/lib.rs")),
  );
  const emittedBytes = fs.readFileSync(emitted.filename);
  const generatedBytes = fs.readFileSync(path.join(nativeDir, ".artifacts/native", generated[0]));
  assert(generatedBytes.equals(emittedBytes), "generated addon differs from actual Cargo artifact");
  const frozen = path.join(directory, "formatter-observe.node");
  fs.writeFileSync(frozen, generatedBytes, { flag: "wx" });
  const receipt = {
    schema: "vize.public-native-formatter-build",
    version: realToolchain === null ? 1 : 2,
    source: before.source,
    environment,
    process,
    emitted,
    generated: { name: generated[0], sha256: hash(generatedBytes) },
    frozen: { path: frozen, sha256: hash(generatedBytes) },
    toolchain: {
      rustc: realToolchain?.rustc ?? execFileSync("rustc", ["-Vv"]).toString(),
      cargo: realToolchain?.cargo ?? cargoVersion(),
      node: globalThis.process.version,
      napi: napiToolchain(nativeDir),
      ...("version" in before
        ? { provider: before.toolchain, after: realToolchain?.observation }
        : {}),
    },
  };
  fs.writeFileSync(nativeHistoryReceipt(nativeDir), `${JSON.stringify(receipt)}\n`);
  return receipt;
}

export function validateNativeHistoryCommand(nativeDir: string, command: unknown) {
  assert.deepEqual(command, [
    "pnpm",
    "exec",
    "napi",
    "build",
    "--platform",
    "--manifest-path",
    "../../crates/vize_vitrine/Cargo.toml",
    "-p",
    "vize_vitrine",
    "--features",
    "napi,legacy",
    "--output-dir",
    path.join(nativeDir, ".artifacts/native"),
    "--no-js",
    "--",
    ...nativeHistoryCargoOptions,
  ]);
}

export function validateNativeHistoryBuild(nativeDir: string, receipt: unknown): unknown {
  assertRecord(receipt);
  if (receipt.schema === "vize.public-native-formatter-ci-build")
    return validateCiBuild(nativeDir, receipt);
  assert.equal(receipt.schema, "vize.public-native-formatter-build");
  assert(receipt.version === 1 || receipt.version === 2);
  assert.deepEqual(receipt.source, nativeHistorySource(nativeDir));
  validateNativeHistoryEnvironment(receipt.environment);
  assertRecord(receipt.process);
  validateNativeHistoryCommand(nativeDir, receipt.process.command);
  assert.equal(receipt.process.exitStatus, 0);
  assert.equal(receipt.process.signal, null);
  assert.equal(receipt.process.error, null);
  for (const stream of ["stdout", "stderr"] as const) {
    const raw = fs.readFileSync(
      path.join(nativeHistoryDirectory(nativeDir), `cargo.${stream}.bin`),
    );
    assert.deepEqual(receipt.process[stream], bytes(raw));
  }
  assertRecord(receipt.process.stdout);
  assert(typeof receipt.process.stdout.base64 === "string");
  assert.deepEqual(
    receipt.emitted,
    emittedNativeArtifact(Buffer.from(receipt.process.stdout.base64, "base64")),
  );
  assertRecord(receipt.emitted);
  assertRecord(receipt.emitted.cargo);
  assertArtifact(receipt.emitted.cargo);
  validateNativeHistoryProfile(receipt.emitted.cargo.profile);
  assert(typeof receipt.emitted.cargo.target.src_path === "string");
  assert.equal(
    fs.realpathSync(receipt.emitted.cargo.target.src_path),
    fs.realpathSync(path.join(nativeDir, "../../crates/vize_vitrine/src/lib.rs")),
  );
  assert(typeof receipt.emitted.filename === "string");
  assertRecord(receipt.generated);
  assert.equal(hash(fs.readFileSync(receipt.emitted.filename)), receipt.generated.sha256);
  assertRecord(receipt.frozen);
  assert(typeof receipt.frozen.path === "string");
  assert.equal(
    fs.realpathSync(receipt.frozen.path),
    fs.realpathSync(path.join(nativeHistoryDirectory(nativeDir), "formatter-observe.node")),
  );
  assert.equal(hash(fs.readFileSync(receipt.frozen.path)), receipt.frozen.sha256);
  assert.equal(receipt.frozen.sha256, receipt.generated.sha256);
  assertRecord(receipt.toolchain);
  if (receipt.version === 2) {
    const actual = validateNativeHistoryToolchain(
      nativeDir,
      receipt.toolchain.provider,
      "consumer",
    );
    assert.equal(receipt.toolchain.rustc, actual.rustc);
    assert.equal(receipt.toolchain.cargo, actual.cargo);
    assertRecord(receipt.toolchain.after);
    assert.equal(receipt.toolchain.after.phase, "producer-after-build");
    assert.equal(receipt.toolchain.after.cwd, actual.observation.cwd);
    assert.equal(receipt.toolchain.after.qualified, true);
    assert.deepEqual(receipt.toolchain.after.images, actual.observation.images);
    for (const tool of ["rustc", "cargo"] as const) {
      assertRecord(receipt.toolchain.after.versions);
      assert.deepEqual(receipt.toolchain.after.versions[tool], actual.observation.versions[tool]);
    }
  } else {
    assert.equal(receipt.toolchain.rustc, execFileSync("rustc", ["-Vv"]).toString());
    assert.equal(receipt.toolchain.cargo, cargoVersion());
  }
  assert.equal(receipt.toolchain.node, globalThis.process.version);
  assert.deepEqual(receipt.toolchain.napi, napiToolchain(nativeDir));
  return receipt;
}
