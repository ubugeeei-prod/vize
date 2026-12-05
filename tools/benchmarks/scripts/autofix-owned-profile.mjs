import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { symbolizedDiagnostic } from "./autofix-owned-profile-diagnostic.mjs";
import {
  BASE,
  HEAD,
  HARNESS,
  HARNESS_BLOB,
  BASELINE_HARNESS_BLOB,
  LARGE_HARNESS,
  LARGE_HARNESS_BLOB,
  LARGE_TEST,
  LARGE_LABELS,
  MEDIUM_HARNESS,
  MEDIUM_HARNESS_BLOB,
  MEDIUM_TEST,
  MEDIUM_LABELS,
  EMISSION_HARNESS,
  EMISSION_HARNESS_BLOB,
  EMISSION_TEST,
  EMISSION_LABELS,
  LABELS,
  TEST,
  releaseTestCommand,
  parseBuildOutput,
  selectExecutable,
  validateBuildEnvironment,
  validateHostCargoConfig,
  validateSourceLock,
  validateOutput,
} from "./autofix-owned-profile-contract.mjs";

const workspace = realpathSync(process.env.GITHUB_WORKSPACE);
const driver = path.join(workspace, "driver");
const head = path.join(workspace, "head");
const base = path.join(workspace, "base");
const evidence = path.join(workspace, "autofix-owned-profile");
// A failed or retried build never inherits a target from an earlier execution.
const target = path.join(
  realpathSync(process.env.RUNNER_TEMP),
  `autofix-owned-profile-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
assert(!existsSync(evidence), "evidence directory already exists");
mkdirSync(evidence);
const manifest = {
  schema: 1,
  purpose:
    "immutable owned-autofix release library observations; no regression threshold is inferred",
  started_at: new Date().toISOString(),
  commands: [],
};
const save = () =>
  writeFileSync(path.join(evidence, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function execute(label, executable, args, cwd = workspace, env = process.env) {
  assert(/^[a-z0-9-]+$/u.test(label));
  const stdoutPath = path.join(evidence, `${label}.stdout`);
  const stderrPath = path.join(evidence, `${label}.stderr`);
  const stdout = openSync(stdoutPath, "wx");
  const stderr = openSync(stderrPath, "wx");
  let result;
  const started_at = new Date().toISOString();
  try {
    result = spawnSync(executable, args, { cwd, env, stdio: ["ignore", stdout, stderr] });
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  manifest.commands.push({
    label,
    executable,
    args,
    cwd,
    started_at,
    ended_at: new Date().toISOString(),
    status: result.status,
    signal: result.signal,
    error: result.error?.message,
    stdout: path.basename(stdoutPath),
    stderr: path.basename(stderrPath),
  });
  save();
  assert.ifError(result.error);
  assert.equal(result.signal, null, `${label} terminated by signal`);
  assert.equal(result.status, 0, `${label} failed; inspect retained logs`);
  return readFileSync(stdoutPath, "utf8");
}

function git(root, args) {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function sourceIdentity(root, expected) {
  assert.match(expected, /^[a-f0-9]{40}$/u);
  const commit = git(root, ["rev-parse", "HEAD"]).trim();
  assert.equal(commit, expected, `wrong checkout: ${root}`);
  git(root, ["diff", "--no-ext-diff", "--exit-code", "HEAD", "--"]);
  assert.equal(
    git(root, ["status", "--porcelain", "--untracked-files=normal"]),
    "",
    `dirty source: ${root}`,
  );
  return { commit, tree: git(root, ["rev-parse", "HEAD^{tree}"]).trim() };
}

function physicalBlob(root, file) {
  const location = path.join(root, file);
  assert(lstatSync(location).isFile(), `source is not a regular file: ${file}`);
  const blob = git(root, ["rev-parse", `HEAD:${file}`]).trim();
  assert.equal(
    git(root, ["hash-object", "--no-filters", location]).trim(),
    blob,
    `physical source differs from Git: ${file}`,
  );
  return { file, blob, sha256: sha256(readFileSync(location)) };
}

function legacyBody(root) {
  const text = readFileSync(path.join(root, "crates/vize/src/commands/lint/fix.rs"), "utf8");
  const start = text.indexOf("pub(super) fn apply_lint_fixes(");
  const end = text.indexOf("pub(super) fn jsx_lang_for_path(", start);
  assert(start >= 0 && end > start, "missing legacy source boundaries");
  return text.slice(start, end);
}

function elfIdentity(file) {
  assert(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file), file, "ELF path contains a symlink");
  const bytes = readFileSync(file);
  assert.deepEqual(
    [...bytes.subarray(0, 4)],
    [0x7f, 0x45, 0x4c, 0x46],
    "test executable is not an ELF",
  );
  return { file, bytes: bytes.length, sha256: sha256(bytes) };
}

try {
  assert.equal(
    process.env.HEAD_SHA,
    HEAD,
    "campaign source must be the explicit immutable head input",
  );
  assert.equal(
    process.env.BASE_SHA,
    BASE,
    "campaign base must match its original legacy implementation",
  );
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.env.RUSTUP_TOOLCHAIN, "1.100.0");
  assert.equal(process.env.CARGO_INCREMENTAL, "0");
  assert.equal(process.env.CARGO_BUILD_JOBS, "8");
  assert(!existsSync(target), "fresh target directory already exists");
  validateBuildEnvironment(process.env);
  manifest.environment = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(PATH|RUSTUP_TOOLCHAIN|RUSTFLAGS|RUSTC|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|CARGO_(BUILD_.*|PROFILE_.*|TARGET_.*|INCREMENTAL|ENCODED_RUSTFLAGS|HOME|TERM_COLOR)|GOMAXPROCS|GITHUB_(RUN_ID|RUN_ATTEMPT|WORKFLOW_SHA)|RUNNER_(OS|ARCH))$/u.test(
        name,
      ),
    ),
  );
  manifest.environment.CARGO_TARGET_DIR = target;
  manifest.sources = {
    driver: sourceIdentity(driver, process.env.DRIVER_SHA),
    head: sourceIdentity(head, HEAD),
    base: sourceIdentity(base, BASE),
  };
  manifest.source_files = [
    "Cargo.toml",
    "Cargo.lock",
    ".cargo/config.toml",
    "crates/vize/Cargo.toml",
    "crates/vize/src/commands/lint/fix.rs",
    "crates/vize/src/commands/check/runner/output.rs",
    "crates/vize/src/commands/check/runner/socket_legacy.rs",
    "crates/vize_patina/src/diagnostic.rs",
    "crates/vize_patina/src/diagnostic/types.rs",
    "crates/vize_patina/src/diagnostic/fix_plan.rs",
    "davinci/vize_l1/Cargo.toml",
    "davinci/vize_l1/src/edit.rs",
    "davinci/vize_l1/src/edit/text_edit.rs",
    "davinci/vize_l1/src/edit/emission.rs",
    "davinci/vize_l1/src/edit/selection.rs",
    "davinci/vize_l1/src/edit/selection/kernel.rs",
    "davinci/vize_l1/src/edit/selection/kernel/arithmetic_tests.rs",
    "davinci/vize_l1/src/edit/selection/tests.rs",
    "docs/davinci/plan/storage-inventory.tsv",
    HARNESS,
    LARGE_HARNESS,
    MEDIUM_HARNESS,
    EMISSION_HARNESS,
  ].map((file) => physicalBlob(head, file));
  manifest.base_source_files = [
    "Cargo.toml",
    "Cargo.lock",
    ".cargo/config.toml",
    "crates/vize/Cargo.toml",
    "crates/vize/src/commands/lint/fix.rs",
    "crates/vize/src/commands/check/runner/output.rs",
    "crates/vize/src/commands/check/runner/socket_legacy.rs",
    "crates/vize_patina/src/diagnostic.rs",
    "crates/vize_patina/src/diagnostic/types.rs",
    "crates/vize_patina/src/diagnostic/fix_plan.rs",
    "davinci/vize_l1/Cargo.toml",
    "davinci/vize_l1/src/edit.rs",
  ].map((file) => physicalBlob(base, file));
  manifest.source_locks = {
    base: manifest.base_source_files.find(({ file }) => file === "Cargo.lock"),
    head: manifest.source_files.find(({ file }) => file === "Cargo.lock"),
  };
  for (const [side, identity] of Object.entries(manifest.source_locks))
    validateSourceLock(side, identity);
  assert.equal(
    manifest.source_files.find(({ file }) => file === HARNESS).blob,
    HARNESS_BLOB,
    "campaign harness changed",
  );
  assert.equal(
    manifest.source_files.find(({ file }) => file === LARGE_HARNESS).blob,
    LARGE_HARNESS_BLOB,
    "large source harness changed",
  );
  assert.equal(
    manifest.source_files.find(({ file }) => file === MEDIUM_HARNESS).blob,
    MEDIUM_HARNESS_BLOB,
    "medium source harness changed",
  );
  assert.equal(
    manifest.source_files.find(({ file }) => file === EMISSION_HARNESS).blob,
    EMISSION_HARNESS_BLOB,
    "separate emission countercase harness changed",
  );
  const harness = readFileSync(path.join(head, HARNESS));
  const addedModule = Buffer.from("\nmod large;\nmod medium;\n");
  assert(harness.subarray(-addedModule.length).equals(addedModule));
  const originalHarness = harness.subarray(0, -addedModule.length);
  assert.equal(
    createHash("sha1")
      .update(`blob ${originalHarness.length}\0`)
      .update(originalHarness)
      .digest("hex"),
    BASELINE_HARNESS_BLOB,
    "the original seven-case measurement changed",
  );
  manifest.driver_files = [
    "tools/benchmarks/scripts/autofix-owned-profile.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-contract.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-contract.test.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-diagnostic.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-elf.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-elf.test.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-mapping.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-mapping.test.mjs",
    "tools/benchmarks/scripts/autofix-owned-profile-replay.py",
    "tools/benchmarks/scripts/autofix-owned-profile-replay.test.py",
    "tools/benchmarks/scripts/fixtures/autofix-owned-profile-cargo-artifact.json",
    "tools/config/pkl/workflows/checks/pr-performance-observation.pkl",
    ".github/workflows/pr-performance-observation.yml",
  ].map((file) => physicalBlob(driver, file));
  assert.equal(legacyBody(head), legacyBody(base), "historical comparator source changed");
  manifest.legacy_body_sha256 = sha256(legacyBody(head));
  const cargo = readFileSync(path.join(head, "Cargo.toml"), "utf8");
  manifest.release_profile = cargo.slice(
    cargo.indexOf("[profile.release]"),
    cargo.indexOf("[profile.dev.package.sha2]"),
  );
  assert.match(manifest.release_profile, /lto = "fat"/u);
  assert.match(manifest.release_profile, /codegen-units = 1/u);
  const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME, ".cargo");
  assert.equal(
    realpathSync(cargoHome),
    realpathSync(path.join(process.env.HOME, ".cargo")),
    "Wild action and Cargo must use the same host config",
  );
  assert(
    !existsSync(path.join(cargoHome, "config")),
    "legacy host Cargo config is not part of the pinned recipe",
  );
  const hostConfig = readFileSync(path.join(cargoHome, "config.toml"), "utf8");
  validateHostCargoConfig(hostConfig, path.join(process.env.RUNNER_TEMP, "wild-install/wild"));
  manifest.host_cargo_configs = ["config", "config.toml"]
    .filter((name) => existsSync(path.join(cargoHome, name)))
    .map((name) => ({
      file: path.join(cargoHome, name),
      sha256: sha256(readFileSync(path.join(cargoHome, name))),
    }));
  save();
  assert.match(execute("rustc-version", "rustc", ["-vV"]), /^release: 1\.100\.0$/mu);
  assert.match(execute("cargo-version", "cargo", ["-vV"]), /^release: 1\.100\.0$/mu);
  execute("node-version", process.execPath, ["--version"]);
  execute("python-version", "python3", ["--version"]);
  execute("elf-controls", process.execPath, [
    "--test",
    path.join(driver, "tools/benchmarks/scripts/autofix-owned-profile-elf.test.mjs"),
    path.join(driver, "tools/benchmarks/scripts/autofix-owned-profile-mapping.test.mjs"),
  ]);
  execute("replay-controls", "python3", [
    "-I",
    "-B",
    path.join(driver, "tools/benchmarks/scripts/autofix-owned-profile-replay.test.py"),
  ]);
  execute("host-cpu", "lscpu", []);
  execute("host-kernel", "uname", ["-a"]);
  execute("linker-version", path.join(process.env.RUNNER_TEMP, "wild-install/wild"), ["--version"]);
  manifest.linker = elfIdentity(
    realpathSync(path.join(process.env.RUNNER_TEMP, "wild-install/wild")),
  );
  const env = { ...process.env, CARGO_TARGET_DIR: target };
  const buildLog = execute(
    "build",
    "cargo",
    [
      "test",
      "--locked",
      "--release",
      "-p",
      "vize",
      "--lib",
      "--no-run",
      "--message-format=json",
      "--verbose",
      "--verbose",
      "--color",
      "never",
    ],
    head,
    env,
  );
  const { records, verbose } = parseBuildOutput(buildLog);
  manifest.cargo_verbose_stdout = verbose;
  assert(
    records.some((record) => record.reason === "build-finished" && record.success === true),
    "missing successful build record",
  );
  const artifact = selectExecutable(records, head, target);
  manifest.rustc_test_command = releaseTestCommand(
    readFileSync(path.join(evidence, "build.stderr"), "utf8"),
  );
  assert.equal(artifact.fresh, false, "test artifact was reused");
  manifest.cargo_artifact = artifact;
  manifest.elf = elfIdentity(artifact.executable);
  const notes = execute("elf-notes", "readelf", ["--notes", artifact.executable]);
  const ids = [...notes.matchAll(/Build ID: ([a-f0-9]+)/gu)].map((match) => match[1]);
  assert.equal(ids.length, 1, "ELF must have exactly one build ID");
  manifest.elf.build_id = ids[0];
  const retained = path.join(evidence, "vize-release-lib-test.elf");
  copyFileSync(artifact.executable, retained);
  assert.equal(elfIdentity(retained).sha256, manifest.elf.sha256);
  manifest.elf.retained = path.basename(retained);
  save();
  const reports = [];
  for (const { label, test, labels, reportFile } of [
    { label: "paired-fix-batches", test: TEST, labels: LABELS, reportFile: "report.json" },
    {
      label: "large-paired-fix-batches",
      test: LARGE_TEST,
      labels: LARGE_LABELS,
      reportFile: "large-report.json",
    },
    {
      label: "medium-paired-fix-batches",
      test: MEDIUM_TEST,
      labels: MEDIUM_LABELS,
      reportFile: "medium-report.json",
    },
    {
      label: "paired-edit-emission-controls",
      test: EMISSION_TEST,
      labels: EMISSION_LABELS,
      reportFile: "emission-report.json",
    },
  ]) {
    const listing = execute(
      `${label}-list`,
      artifact.executable,
      [test, "--exact", "--ignored", "--list"],
      head,
      env,
    );
    assert.equal(listing.trim(), `${test}: test\n\n1 test, 0 benchmarks`);
    assert.equal(
      elfIdentity(artifact.executable).sha256,
      manifest.elf.sha256,
      "ELF changed before measurement",
    );
    const stdout = execute(
      label,
      artifact.executable,
      [test, "--exact", "--ignored", "--nocapture", "--test-threads=1"],
      head,
      env,
    );
    assert.equal(
      elfIdentity(artifact.executable).sha256,
      manifest.elf.sha256,
      "executed ELF changed",
    );
    const report = validateOutput(
      stdout,
      readFileSync(path.join(evidence, `${label}.stderr`), "utf8"),
      test,
      labels,
    );
    writeFileSync(path.join(evidence, reportFile), JSON.stringify(report, null, 2) + "\n");
    reports.push({ label, ...report });
  }
  try {
    symbolizedDiagnostic({
      driver,
      head,
      evidence,
      measured: artifact.executable,
      command: manifest.rustc_test_command,
      env,
      execute,
      elfIdentity,
      sha256,
      record: (diagnostic) => {
        manifest.diagnostic = diagnostic;
        save();
      },
    });
  } catch (error) {
    manifest.diagnostic_failure = error.stack || String(error);
    throw error;
  } finally {
    assert.equal(elfIdentity(retained).sha256, manifest.elf.sha256);
    manifest.sources_after = {
      driver: sourceIdentity(driver, process.env.DRIVER_SHA),
      head: sourceIdentity(head, HEAD),
      base: sourceIdentity(base, BASE),
    };
    assert.deepEqual(manifest.sources_after, manifest.sources);
    for (const before of manifest.source_files)
      assert.deepEqual(physicalBlob(head, before.file), before);
    for (const before of manifest.base_source_files)
      assert.deepEqual(physicalBlob(base, before.file), before);
    manifest.source_locks_after = {
      base: physicalBlob(base, "Cargo.lock"),
      head: physicalBlob(head, "Cargo.lock"),
    };
    for (const [side, identity] of Object.entries(manifest.source_locks_after))
      validateSourceLock(side, identity);
    assert.deepEqual(manifest.source_locks_after, manifest.source_locks);
    save();
  }
  const summary = [
    "Observed release library autofix batches",
    "",
    `Head: ${HEAD}`,
    `Base: ${BASE}`,
    `Driver: ${process.env.DRIVER_SHA}`,
    `ELF SHA256: ${manifest.elf.sha256}`,
    `Exact-code diagnostic .text SHA256: ${manifest.diagnostic.text.qualified.sha256}`,
    "",
    "All original 217 raw samples, 124 large-source samples, and 124 medium/spill-boundary samples are retained separately. A separate 124-pair dense byte/long/Unicode/empty-insertion countercase report is also retained. All four measurements execute the same ELF. Ratios compare selected/original; no samples are discarded. This job validates custody and measurement completeness; its success does not assert absence of performance regressions.",
    "",
    "| Case | Original p50 ns | Selected p50 ns | Original p95 ns | Selected p95 ns | Median ratio |",
    "|---|---:|---:|---:|---:|---:|",
    ...reports
      .flatMap((report) => report.cases)
      .map(
        (entry) =>
          `| ${entry.label} | ${entry.original_p50_ns} | ${entry.selected_p50_ns} | ${entry.original_p95_ns} | ${entry.selected_p95_ns} | ${entry.median_ratio.toFixed(6)} |`,
      ),
    "",
  ].join("\n");
  writeFileSync(path.join(evidence, "summary.md"), summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    writeFileSync(process.env.GITHUB_STEP_SUMMARY, summary, { flag: "a" });
  manifest.validated = true;
} catch (error) {
  manifest.validated = false;
  manifest.failure = error.stack || String(error);
  throw error;
} finally {
  manifest.finished_at = new Date().toISOString();
  save();
}
