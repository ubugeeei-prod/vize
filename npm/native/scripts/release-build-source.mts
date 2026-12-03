/** Source-owned release custody. These are observations, never performance admission. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { nativeHistorySource } from "./formatter-history-build.mts";

export const releaseLocks = [
  "Cargo.lock",
  "crates/vize_incremental/providers/graph/Cargo.lock",
  "tests/formal/creusot/Cargo.lock",
  "editors/zed/Cargo.lock",
] as const;
export const releaseWrappers = [
  "package.json",
  "index.js",
  "index.d.ts",
  "native-binding.js",
  "native-binding-identity.js",
  "native-targets.js",
] as const;
export const releaseOwners = [
  "npm/native/scripts/build-local.mts",
  "npm/native/scripts/native-build-environment.mjs",
  "npm/native/scripts/release-build-source.mts",
  "npm/native/scripts/release-build-capture.mts",
  "npm/native/scripts/release-build-observation.mts",
] as const;
export const releaseDigest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export function releaseSave(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const fd = openSync(file, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export interface RetainedFile {
  source: string;
  retained: string;
  bytes: number;
  sha256: string;
}
export function retainReleaseFile(source: string, retained: string): RetainedFile {
  const before = statSync(source, { bigint: true }),
    bytes = readFileSync(source),
    after = statSync(source, { bigint: true });
  mkdirSync(path.dirname(retained), { recursive: true });
  const fd = openSync(retained, "wx", 0o444);
  try {
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  const record = { source, retained, bytes: bytes.length, sha256: releaseDigest(bytes) };
  // Retain the attempted buffer before rejecting a concurrent source change.
  assert.equal(before.size, after.size);
  assert.equal(before.mtimeNs, after.mtimeNs);
  assert.equal(BigInt(bytes.length), before.size);
  return record;
}
export function releaseSource(nativeDir: string, directory: string) {
  const root = path.resolve(nativeDir, "../..");
  const files = [...releaseLocks, "pnpm-lock.yaml", "Cargo.toml", ...releaseOwners].map((file) =>
    retainReleaseFile(path.join(root, file), path.join(directory, "source", file)),
  );
  const wrappers = releaseWrappers.map((file) =>
    retainReleaseFile(path.join(nativeDir, file), path.join(directory, "package", file)),
  );
  releaseSave(path.join(directory, "files-before-source-validation.json"), { files, wrappers });
  const source = nativeHistorySource(nativeDir);
  const toml = readFileSync(path.join(directory, "source/Cargo.toml"), "utf8");
  const release = toml.match(/^\[profile\.release\]\r?\n([\s\S]*?)(?=^\[|$(?![\s\S]))/mu)?.[1];
  assert.notEqual(release, undefined, "owning source release profile is missing");
  for (const line of [
    "opt-level = 3",
    'lto = "fat"',
    "codegen-units = 1",
    'panic = "unwind"',
    "debug = false",
    "debug-assertions = false",
    "overflow-checks = false",
    "incremental = false",
  ])
    assert.equal(
      release!.split(/\r?\n/u).filter((value) => value === line).length,
      1,
      `normal source release setting: ${line}`,
    );
  const result = { source, files, wrappers, releaseProfile: release };
  releaseSave(path.join(directory, "source.json"), result);
  return result;
}
export type ReleaseSource = ReturnType<typeof releaseSource>;
export function releaseProvider(nativeDir: string, directory: string) {
  const require = createRequire(path.join(nativeDir, "package.json"));
  const root = path.dirname(require.resolve("@napi-rs/cli/package.json"));
  const files = ["package.json", "dist/cli.js", "src/api/build.ts", "src/commands/build.ts"].map(
    (file) => retainReleaseFile(path.join(root, file), path.join(directory, "provider", file)),
  );
  files.push(
    retainReleaseFile(
      path.join(nativeDir, "node_modules/.bin/napi"),
      path.join(directory, "provider-invocation/napi"),
    ),
  );
  const metadata: unknown = JSON.parse(
    readFileSync(path.join(directory, "provider/package.json"), "utf8"),
  );
  assert(metadata && typeof metadata === "object" && "version" in metadata);
  assert("name" in metadata);
  assert.equal(metadata.name, "@napi-rs/cli");
  assert.equal(
    metadata.version,
    "3.10.12",
    "the inspected Option.Rest/inherited-stdio provider must stay pinned",
  );
  const result = { root, version: metadata.version, files };
  releaseSave(path.join(directory, "provider.json"), result);
  return result;
}
export function releaseFileIdentity(files: readonly RetainedFile[]) {
  return files.map(({ source, bytes, sha256 }) => ({ source, bytes, sha256 }));
}
export function releaseCompilerEnvironment(environment: NodeJS.ProcessEnv) {
  const keys = new Set([
    "PATH",
    "CARGO_HOME",
    "RUSTUP_HOME",
    "PNPM_HOME",
    "CARGO",
    "CARGO_TARGET_DIR",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_TARGET_DIR",
    "CARGO_BUILD_JOBS",
    "CARGO_INCREMENTAL",
    "RUSTC",
    "RUSTUP_TOOLCHAIN",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "CARGO_BUILD_RUSTFLAGS",
    "CC",
    "CXX",
    "SDKROOT",
    "VIZE_NATIVE_BUILD_TOKEN",
  ]);
  for (const key of Object.keys(environment))
    if (/^CARGO_(?:PROFILE_|TARGET_.*_RUSTFLAGS$)/u.test(key)) keys.add(key);
  return Object.fromEntries([...keys].sort().map((key) => [key, environment[key] ?? null]));
}
export function requireNormalReleaseEnvironment(environment: NodeJS.ProcessEnv): void {
  for (const key of [
    "CARGO",
    "CARGO_BUILD_TARGET",
    "CARGO_BUILD_TARGET_DIR",
    "CARGO_INCREMENTAL",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "CARGO_BUILD_RUSTFLAGS",
  ])
    assert.equal(
      environment[key],
      undefined,
      `capture must not alter the normal provider via ${key}`,
    );
  assert.equal(
    Object.keys(environment).filter((key) => /^CARGO_(?:PROFILE_|TARGET_.*_RUSTFLAGS$)/u.test(key))
      .length,
    0,
    "normal release uses source-owned compiler settings",
  );
}
export const releaseCaptureRoot = (nativeDir: string) =>
  path.join(nativeDir, ".artifacts/release-build-capture");
export const releaseRequestPath = (nativeDir: string) =>
  path.join(releaseCaptureRoot(nativeDir), "request.json");
export function requireUnusedTarget(environment: NodeJS.ProcessEnv): string {
  const target = environment.CARGO_TARGET_DIR;
  assert(target && path.isAbsolute(target), "a separate explicit empty Cargo target is required");
  assert(!existsSync(target), "the role's Cargo target must not have existed before this build");
  return target;
}
