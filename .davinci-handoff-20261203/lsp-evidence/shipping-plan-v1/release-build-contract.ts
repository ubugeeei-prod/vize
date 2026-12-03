/** Prospective normal-shipping Cargo admission. It does not launch a compiler. */
import assert from "node:assert/strict";
import { isAbsolute, join, resolve } from "node:path";

export const RELEASE_ARGV = [
  "cargo",
  "build",
  "--locked",
  "--release",
  "-p",
  "vize",
  "--target",
  "x86_64-unknown-linux-gnu",
  "--message-format=json-render-diagnostics",
] as const;
export const SHIPPING_RECIPE = "cargo build --release -p vize";
export const SOURCE_PATH = "${GITHUB_WORKSPACE}/source";
export const BUILD_ORDER = ["base", "head"] as const;
export const FORBIDDEN_BUILD_ENV =
  /^(?:RUSTC|RUSTDOC|RUSTFLAGS|VIZE_(?:CACHE_OBSERVER|CACHE_CUSTODY_CAPTURE|ROUTE_PROFILE)(?:_|$)|LD_PRELOAD$|LD_LIBRARY_PATH$|DYLD_)/u;
const allowedCargoEnvironment = new Set([
  "CARGO_BUILD_JOBS",
  "CARGO_TARGET_DIR",
  "CARGO_HOME",
  "CARGO_TERM_COLOR",
  "CARGO_NET_OFFLINE",
  "CARGO_NET_RETRY",
  "CARGO_HTTP_TIMEOUT",
  "CARGO_HTTP_MULTIPLEXING",
]);

export interface CargoArtifact extends Record<string, unknown> {
  executable: string;
  fresh: false;
  features: string[];
}
function object(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
export function strictUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function verifyReleaseArtifact(
  rawCargoStdout: Uint8Array,
  targetDir: string,
): CargoArtifact {
  assert(isAbsolute(targetDir));
  const events: unknown[] = strictUtf8(rawCargoStdout)
    .split(/\r?\n/u)
    .filter((line) => line.length > 0)
    .map((line): unknown => JSON.parse(line));
  const artifacts = events.filter((event) => {
    object(event);
    if (event.reason !== "compiler-artifact") return false;
    object(event.target);
    return (
      event.target.name === "vize" &&
      Array.isArray(event.target.kind) &&
      event.target.kind.includes("bin")
    );
  });
  assert.equal(artifacts.length, 1, "one actual normal CLI artifact required");
  const artifact = artifacts[0];
  object(artifact);
  assert.equal(artifact.fresh, false, "independent empty target must compile the actual image");
  assert.equal(
    artifact.executable,
    join(resolve(targetDir), "x86_64-unknown-linux-gnu", "release", "vize"),
  );
  object(artifact.profile);
  assert.equal(artifact.profile.test, false);
  assert.equal(artifact.profile.opt_level, "3");
  assert.equal(artifact.profile.debug_assertions, false);
  assert.equal(artifact.profile.overflow_checks, false);
  assert(Array.isArray(artifact.features));
  const features = artifact.features;
  assert(features.every((feature): feature is string => typeof feature === "string"));
  assert.deepEqual([...features].sort(), ["default", "glyph", "maestro"]);
  return { ...artifact, executable: String(artifact.executable), fresh: false, features };
}
export function verifyNormalElf(bytes: Uint8Array): void {
  assert(bytes.length >= 64);
  assert.deepEqual([...bytes.subarray(0, 6)], [0x7f, 0x45, 0x4c, 0x46, 2, 1]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  assert.equal(view.getUint16(18, true), 62, "actual x86_64 shipping ELF required");
}
export function verifyBuildEnvironment(env: NodeJS.ProcessEnv, targetDir: string): void {
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (
      FORBIDDEN_BUILD_ENV.test(name) ||
      (name.startsWith("CARGO_") && !allowedCargoEnvironment.has(name))
    )
      throw new Error(`unapproved compiler/observer override: ${name}`);
  }
  assert(isAbsolute(targetDir));
  assert.equal(env.CARGO_TARGET_DIR, resolve(targetDir));
  assert.equal(env.CARGO_BUILD_JOBS, "2");
  assert.equal(env.RUSTUP_TOOLCHAIN, "1.100.0");
}
