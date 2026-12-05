import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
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
// Diagnostic retention precedes strict profile/feature acceptance. A refused
// receipt never makes these images eligible for capture or counter execution.
export function retainProducedImages(raw, head, target, out) {
  const images = [],
    parseErrors = [];
  const records = raw.stdout
    .split(/\r?\n/u)
    .filter(Boolean)
    .flatMap((line, index) => {
      try {
        return [{ value: JSON.parse(line), line: index + 1 }];
      } catch {
        parseErrors.push({
          line: index + 1,
          reason: "incomplete or non-JSON Cargo row; raw stream retained",
        });
        return [];
      }
    });
  const seen = new Set();
  for (const { value: unit, line } of records) {
    if (
      !unit ||
      typeof unit !== "object" ||
      unit.reason !== "compiler-artifact" ||
      unit.target?.name !== "vize_patina" ||
      unit.manifest_path !== `${head}/crates/vize_patina/Cargo.toml` ||
      unit.target.src_path !== `${head}/crates/vize_patina/src/lib.rs` ||
      typeof unit.package_id !== "string" ||
      !unit.package_id.startsWith(`path+file://${head}/crates/vize_patina#`) ||
      typeof unit.executable !== "string" ||
      seen.has(unit.executable)
    )
      continue;
    seen.add(unit.executable);
    const image = { line, cargo_artifact: unit, diagnostic_only: true, execution_eligible: false };
    images.push(image);
    try {
      assert(path.isAbsolute(unit.executable));
      assert(
        unit.executable.startsWith(target + path.sep),
        "owned image stays within fresh target",
      );
      assert.equal(realpathSync(unit.executable), unit.executable);
      assert(lstatSync(unit.executable).isFile() && !lstatSync(unit.executable).isSymbolicLink());
      const name = path.basename(unit.executable);
      assert.match(name, /^vize_patina-[a-f0-9]{16}$/u);
      image.original = receipt(unit.executable);
      const directory = path.join(out, "produced-cargo-images");
      mkdirSync(directory, { recursive: true });
      const metadata = path.join(directory, `${images.length - 1}-cargo-artifact.json`);
      writeFileSync(metadata, JSON.stringify(unit, null, 2) + "\n");
      image.raw_metadata = receipt(metadata);
      const copied = path.join(directory, `${images.length - 1}-${name}.elf`);
      copyFileSync(unit.executable, copied);
      chmodSync(copied, 0o444);
      image.retained = receipt(copied);
      assert.equal(image.original.sha256, image.retained.sha256);
      assert.equal(image.original.bytes, image.retained.bytes);
    } catch (error) {
      image.retention_error = { name: error.name, message: error.message };
    }
  }
  return { images, parse_errors: parseErrors };
}
export function assertProducedImages(produced) {
  for (const row of produced.images)
    if (row.retained) {
      assert.deepEqual(receipt(row.original.file), row.original);
      assert.deepEqual(receipt(row.retained.file), row.retained);
      assert.deepEqual(receipt(row.raw_metadata.file), row.raw_metadata);
    }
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
  manifest.produced_cargo_images = retainProducedImages(raw, paths.head, target, out);
  save();
  assert(
    manifest.produced_cargo_images.images.every((row) => !row.retention_error),
    "owned produced images must be retained before eligibility checks",
  );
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
  const produced = manifest.produced_cargo_images.images.find(
    (row) => row.original?.file === original && row.retained && !row.retention_error,
  );
  assert(produced, "strictly accepted Cargo executable needs its prior diagnostic custody copy");
  manifest.build.original_custody_copy = produced.retained;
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
    [manifest.build.original_custody_copy, manifest.build.original_custody_copy.file],
  ])
    assert.deepEqual(receipt(file), record);
  assert.equal(manifest.build.original_before.sha256, manifest.build.retained_before.sha256);
}
