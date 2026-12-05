import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from "node:fs";
import path from "node:path";
import {
  selectExecutable,
  releaseTestCommand,
  validateBuildEnvironment,
  validateHostCargoConfig,
} from "../../scripts/template-key-owned-profile-contract.mjs";
import { runtimeEnv } from "../template_key_counters/contract.mjs";
import { CAPTURE_ARGV, validateCapture } from "./capture-contract.mjs";
import { PIN, ELF, HASH } from "./state.mjs";
import { receipt, assertOverlay, installOverlay } from "./custody.mjs";

export const BUILD_ARGV = Object.freeze([
  "test",
  "--locked",
  "--release",
  "-p",
  "vize_patina",
  "--lib",
  "--no-run",
  "--message-format=json",
  "--verbose",
  "--color",
  "never",
]);
export function validateBuild(raw, head, target) {
  assert.equal(raw.status, 0);
  assert.equal(raw.signal, null);
  assert.equal(raw.error, null);
  const records = raw.stdout.split(/\r?\n/u).filter(Boolean).map(JSON.parse);
  assert.deepEqual(
    records.filter((row) => row.reason === "build-finished"),
    [{ reason: "build-finished", success: true }],
  );
  const unit = selectExecutable(records, head, target);
  assert.deepEqual(unit.features, []);
  return {
    cargo_artifact: unit,
    rustc_command: releaseTestCommand(raw.stderr),
    all_cargo_records: records.length,
  };
}
export function runBuild({ paths, manifest, save, command, out, target }) {
  assert(!existsSync(target), "fresh independent normal-release target required");
  validateBuildEnvironment(process.env);
  const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME, ".cargo");
  assert.equal(realpathSync(cargoHome), realpathSync(path.join(process.env.HOME, ".cargo")));
  assert(!existsSync(path.join(cargoHome, "config")));
  const host = readFileSync(path.join(cargoHome, "config.toml"), "utf8");
  validateHostCargoConfig(host, path.join(process.env.RUNNER_TEMP, "wild-install/wild"));
  manifest.host_cargo_config_sha256 = HASH(host);
  manifest.overlay = installOverlay(paths, manifest.sources_before);
  save();
  const env = { ...process.env, CARGO_TARGET_DIR: target, LC_ALL: "C" };
  const raw = command("build-normal", "cargo", BUILD_ARGV, {
    env,
    timeout: PIN.build_timeout_ms,
    required: false,
  });
  manifest.build = validateBuild(raw, paths.head, target);
  manifest.build.target = target;
  const original = manifest.build.cargo_artifact.executable,
    copied = path.join(out, ELF);
  assert.equal(realpathSync(original), original);
  manifest.build.original_before = receipt(original);
  const bytes = readFileSync(original);
  assert.deepEqual([...bytes.subarray(0, 6)], [127, 69, 76, 70, 2, 1]);
  assert.equal(bytes.readUInt16LE(18), 62);
  copyFileSync(original, copied);
  chmodSync(copied, 0o555);
  manifest.build.retained_before = receipt(copied);
  assert.equal(manifest.build.original_before.sha256, manifest.build.retained_before.sha256);
  assert.equal(manifest.build.original_before.bytes, manifest.build.retained_before.bytes);
  const originalCopy = path.join(out, "cargo-original-release-lib-test.elf");
  copyFileSync(original, originalCopy);
  chmodSync(originalCopy, 0o555);
  manifest.build.original_custody_copy = receipt(originalCopy);
  assert.equal(manifest.build.original_custody_copy.sha256, manifest.build.original_before.sha256);
  save();
  assertOverlay(paths, manifest.sources_before, manifest.overlay);
  const captureDirectory = path.join(out, "normal");
  mkdirSync(captureDirectory);
  const captureEnv = runtimeEnv(env, "original", "UNUSED_CAPTURE_INPUT");
  for (const name of Object.keys(captureEnv).filter((name) => name.startsWith("TEMPLATE_KEY_")))
    delete captureEnv[name];
  captureEnv.TEMPLATE_KEY_EVIDENCE = captureDirectory;
  manifest.capture_environment = captureEnv;
  save();
  const capture = command("capture-all-positive-packets", copied, CAPTURE_ARGV, {
    env: captureEnv,
    timeout: 600000,
    required: false,
  });
  manifest.capture = validateCapture(capture, captureDirectory);
  save();
  assert.equal(manifest.capture.length, 12);
  assertBuildRuntime(manifest, out);
  assertOverlay(paths, manifest.sources_before, manifest.overlay);
  manifest.phase = "normal-built-and-all-packets-validated";
  save();
}
export function assertBuildRuntime(manifest, out) {
  for (const [record, file] of [
    [manifest.build.original_before, manifest.build.cargo_artifact.executable],
    [manifest.build.retained_before, path.join(out, ELF)],
    [manifest.build.original_custody_copy, path.join(out, "cargo-original-release-lib-test.elf")],
  ])
    assert.deepEqual(receipt(file), record);
  assert.equal(manifest.build.original_before.sha256, manifest.build.retained_before.sha256);
}
