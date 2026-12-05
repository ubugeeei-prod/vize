import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordedCommand } from "./commands.mjs";
import {
  BASE,
  HEAD,
  BASE_TREE,
  HEAD_TREE,
  EXAMPLE,
  OVERLAY,
  TRIPLE,
  sha,
  loadSpec,
  physicalDirectory,
  assertPhysicalFileDigest,
  assertOrdinaryCompilerEnvironment,
  validateBuild,
  assertRustControl,
  validatePacket,
  freezeOldWitness,
  compareHeadPacket,
} from "./contract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
function json(file, value) {
  const temporary = `${file}.${process.pid}.tmp`;
  const descriptor = fs.openSync(temporary, "w", 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify(value, null, 2) + "\n");
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.renameSync(temporary, file);
  const directory = fs.openSync(path.dirname(file), "r");
  try {
    fs.fsyncSync(directory);
  } finally {
    fs.closeSync(directory);
  }
}
const digest = (file) => sha(fs.readFileSync(file));
function inside(directory, file) {
  const relative = path.relative(directory, file);
  assert(
    relative &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative),
  );
}
function exactRoot(directory) {
  const result = path.resolve(directory);
  physicalDirectory(result);
  return result;
}
export function preserveExecutable(executable, target, retained) {
  assert(path.isAbsolute(executable));
  inside(target, executable);
  physicalDirectory(path.dirname(executable));
  physicalDirectory(path.dirname(retained));
  assert(fs.lstatSync(executable).isFile());
  fs.copyFileSync(executable, retained, fs.constants.COPYFILE_EXCL);
  return { sha256: digest(retained), bytes: fs.statSync(retained).size };
}

export async function main(args = process.argv.slice(2)) {
  assert.deepEqual(
    args,
    ["--actions"],
    "only the reviewed --actions entry can build or execute products",
  );
  const out = exactRoot(process.env.CANON_FUNCTIONAL_OUT);
  assert(
    !fs.existsSync(path.join(out, "state.json")),
    "a new output directory is required; no retry or overwrite",
  );
  for (const directory of ["commands", "binaries", "captures", "inputs"])
    fs.mkdirSync(path.join(out, directory));
  const state = {
    schema: 1,
    scope:
      "untimed public Canon diagnostic assembly over frozen supplied FinishedDiagnostic inputs",
    source: { base: BASE, head: HEAD, driver: process.env.DRIVER_SHA },
    expected: {
      original_test_cases: 13,
      candidate_new_test_cases: 6,
      capture_processes: 4,
      public_vectors: 324,
      direct_product_processes: 7,
    },
    source_snapshots: [],
    driver_snapshots: [],
    artifacts: [],
    builds: [],
    controls: [],
    captures: [],
    command_outputs: [],
    retained_reports: [],
    requested_product_commands: [],
    completed_product_commands: [],
    failures: [],
    old_witness_frozen: false,
    head_build_started: false,
    functional_complete: false,
    final_custody: false,
    command_journal: "commands/commands.jsonl",
    environment_scope:
      "explicit task overrides only; inherited environment and credentials are not serialized",
  };
  const persist = () => json(path.join(out, "state.json"), state);
  persist();
  let ordinal = 0,
    inFinally = false,
    spec,
    driverRoot,
    roots,
    workspace,
    targetParent,
    cargo,
    rustc,
    oldWitness;
  const overlaid = new Set();
  const deadline = Date.now() + 150 * 60_000;
  function run(
    label,
    executable,
    args,
    { cwd = workspace, env = {}, timeout = 45 * 60_000, allowFailure = false } = {},
  ) {
    if (!inFinally) {
      const remaining = deadline - Date.now();
      assert(
        remaining > 0,
        "functional campaign deadline reached; preserve partial evidence and run final guards",
      );
      timeout = Math.min(timeout, remaining);
    }
    const id = ++ordinal,
      stem = `${String(id).padStart(6, "0")}-${label}`;
    for (const name of Object.keys(env))
      assert(
        [
          "PYTHONDONTWRITEBYTECODE",
          "CARGO_TARGET_DIR",
          "CARGO_INCREMENTAL",
          "CARGO_TERM_COLOR",
          "RUSTC",
          "RUSTUP_TOOLCHAIN",
          "CARGO_BUILD_JOBS",
        ].includes(name),
        "only named noncredential overrides can be recorded",
      );
    const request = { id, label, executable, args, cwd, env_overrides: env, timeout_ms: timeout };
    // Exact task overrides are durable before the reused recorder's own durable
    // start. Inherited environment variables and credentials are never dumped.
    json(path.join(out, "commands", `${stem}.request.json`), request);
    const result = recordedCommand(path.join(out, "commands"), stem, executable, args, {
      cwd,
      env: { ...process.env, ...env },
      timeout,
    });
    const record = {
      ...request,
      ...result.row,
      stdout: `commands/${result.row.stdout}`,
      stderr: `commands/${result.row.stderr}`,
    };
    json(path.join(out, "commands", `${stem}.json`), record);
    state.command_outputs.push({
      id,
      label,
      stdout: record.stdout,
      stderr: record.stderr,
      stdout_sha256: record.stdout_sha256,
      stderr_sha256: record.stderr_sha256,
    });
    persist();
    const response = { ...record, stdoutText: result.stdout, stderrText: result.stderr };
    if (!allowFailure && (record.status !== 0 || record.signal || record.error))
      throw new Error(`command ${label} failed; all raw/partial output retained`);
    return response;
  }
  function git(root, args, label) {
    return run(label, "git", ["-C", root, ...args], { timeout: 60_000 }).stdoutText.trim();
  }
  function physicalSnapshot(role, phase) {
    const root = role === "driver" ? driverRoot : roots[role];
    exactRoot(root);
    const expected = role === "driver" ? state.source.driver : spec.freeze[role].sha;
    const overlays = overlaid.has(role) ? { [OVERLAY]: path.join(here, "capture.rs") } : {};
    const selected = role === "driver" ? [] : Object.keys(spec.freeze.selectedSources[role]);
    const command = run(
      `physical-${role}-${phase}`,
      "python3",
      [
        path.join(here, "physical-custody.py"),
        "capture",
        root,
        expected,
        JSON.stringify(overlays),
        JSON.stringify(selected),
      ],
      { env: { PYTHONDONTWRITEBYTECODE: "1" }, timeout: 180_000 },
    );
    assert.equal(command.stderrText, "");
    const receipt = JSON.parse(command.stdoutText);
    assert.equal(receipt.root, root);
    assert.equal(receipt.head, expected);
    assert.equal(receipt.tree, role === "driver" ? state.driver_tree : spec.freeze[role].tree);
    assert.equal(
      receipt.sparseAbsent,
      0,
      "hosted driver and source checkouts must be physically complete",
    );
    assert.equal(receipt.entries.length, receipt.trackedFilesRead + receipt.unpopulatedGitlinks);
    for (const entry of receipt.selected) {
      const wanted = spec.freeze.selectedSources[role][entry.path];
      if (wanted === null) assert.equal(entry.state, "expected-absent");
      else assertPhysicalFileDigest(path.join(root, entry.path), wanted);
    }
    exactRoot(root);
    assert.equal(
      git(root, ["rev-parse", "--show-toplevel"], `actual-git-root-${role}-${phase}`),
      root,
    );
    const { entries, ...small } = receipt;
    const record = {
      phase,
      role,
      command_id: command.id,
      receipt_sha256: command.stdout_sha256,
      ...small,
    };
    (role === "driver" ? state.driver_snapshots : state.source_snapshots).push(record);
    persist();
    return record;
  }
  function guard(role, phase) {
    physicalSnapshot("driver", phase);
    physicalSnapshot(role, phase);
  }
  function verifyArtifact(artifact) {
    physicalDirectory(path.dirname(artifact.executable));
    physicalDirectory(path.dirname(artifact.retained));
    assertPhysicalFileDigest(artifact.executable, artifact.sha256);
    assertPhysicalFileDigest(artifact.retained, artifact.sha256);
  }
  function harvest(command, role, kind, target) {
    const rows = [],
      malformed = [],
      problems = [];
    for (const line of command.stdoutText.split("\n").filter((line) => line.startsWith("{"))) {
      try {
        rows.push(JSON.parse(line));
      } catch (error) {
        malformed.push(String(error));
      }
    }
    // Save every physically present Cargo-reported executable BEFORE exit,
    // profile, feature, target-count or source-metadata acceptance checks.
    for (const row of rows.filter(
      (row) => row.reason === "compiler-artifact" && typeof row.executable === "string",
    )) {
      const id = `${role}-${kind}-${String(state.artifacts.length + 1).padStart(3, "0")}`;
      const record = {
        id,
        role,
        kind,
        command_id: command.id,
        target_root: target,
        executable: row.executable,
        retained: path.join(out, "binaries", `${id}.elf`),
        artifact: row,
        retained_ok: false,
      };
      state.artifacts.push(record);
      persist();
      try {
        Object.assign(record, preserveExecutable(record.executable, target, record.retained));
        persist();
        assertPhysicalFileDigest(record.executable, record.sha256);
        record.retained_ok = true;
      } catch (error) {
        record.retention_error = String(error);
        problems.push(record.retention_error);
      }
      json(path.join(out, "binaries", `${id}.json`), record);
      persist();
    }
    assert.equal(command.status, 0, "build failure retained before metadata validation");
    assert.equal(command.signal, null);
    assert.equal(command.error, null);
    assert.deepEqual(malformed, []);
    assert.deepEqual(problems, []);
    return rows;
  }
  function build(role, kind) {
    if (role === "head") {
      assert(
        oldWitness && state.old_witness_frozen,
        "candidate builds are forbidden before actual old packet freeze",
      );
      state.head_build_started = true;
      persist();
    }
    const target = path.join(targetParent, role);
    if (!fs.existsSync(target)) fs.mkdirSync(target);
    if (!overlaid.has(role)) {
      guard(role, `before-overlay-${kind}`);
      const file = path.join(roots[role], OVERLAY);
      assert(
        !fs.existsSync(file) &&
          !fs.lstatSync(path.dirname(file), { throwIfNoEntry: false })?.isSymbolicLink(),
      );
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(path.join(here, "capture.rs"), file, fs.constants.COPYFILE_EXCL);
      overlaid.add(role);
    }
    guard(role, `before-build-${kind}`);
    const selection =
      kind === "capture"
        ? ["--example", EXAMPLE]
        : kind === "new-tests"
          ? ["--test", spec.freeze.newTests.target]
          : ["--lib"];
    const args = [
      kind === "capture" ? "build" : "test",
      "--locked",
      "--profile",
      "ci",
      "--target",
      TRIPLE,
      "-p",
      "vize_canon",
      ...selection,
    ];
    if (kind !== "capture") args.push("--no-run");
    args.push("--message-format=json-render-diagnostics", "-vv");
    const command = run(`build-${role}-${kind}`, cargo, args, {
      cwd: roots[role],
      env: {
        CARGO_TARGET_DIR: target,
        CARGO_INCREMENTAL: "0",
        CARGO_TERM_COLOR: "never",
        RUSTC: rustc,
        RUSTUP_TOOLCHAIN: "1.100.0",
        CARGO_BUILD_JOBS: "12",
      },
      timeout: 60 * 60_000,
      allowFailure: true,
    });
    const rows = harvest(command, role, kind, target);
    const name =
      kind === "capture"
        ? EXAMPLE
        : kind === "new-tests"
          ? spec.freeze.newTests.target
          : "vize_canon";
    const candidates = state.artifacts.filter(
      (artifact) => artifact.command_id === command.id && artifact.artifact.target?.name === name,
    );
    assert.equal(candidates.length, 1);
    const retained = candidates[0];
    const rustcCommands = command.stderrText
      .split("\n")
      .filter(
        (line) =>
          line.includes("Running `") &&
          line.includes(`--crate-name ${name} `) &&
          (kind === "capture" ? !line.includes(" --test ") : line.includes(" --test ")),
      );
    assert.equal(rustcCommands.length, 1);
    const binding = {
      role,
      kind,
      source_sha: spec.freeze[role].sha,
      source_tree: spec.freeze[role].tree,
      source_root: roots[role],
      target_root: target,
      executable: retained.executable,
      retained: retained.retained,
      rustc_path: rustc,
    };
    const approved = validateBuild(
      spec,
      binding,
      rows,
      rustcCommands[0],
      fs.readFileSync(retained.retained),
    );
    verifyArtifact(retained);
    retained.validated = true;
    state.builds.push({ ...approved, command_id: command.id, retained_id: retained.id });
    persist();
    return { approved, retained };
  }
  function execute(build, args, label) {
    const role = build.approved.role;
    if (role === "head") assert(oldWitness && state.old_witness_frozen);
    guard(role, `before-execute-${label}`);
    verifyArtifact(build.retained);
    state.requested_product_commands.push(label);
    persist();
    const command = run(`execute-${label}`, build.approved.executable, args, {
      cwd: roots[role],
      timeout: 10 * 60_000,
    });
    verifyArtifact(build.retained);
    state.completed_product_commands.push({
      label,
      command_id: command.id,
      executable_sha256: build.approved.sha256,
    });
    persist();
    return command;
  }
  function control(build, names, prefix, label) {
    const args = prefix ? [prefix] : [];
    args.push("--nocapture", "--color=never", "--test-threads=1");
    const command = execute(build, args, label);
    assertRustControl(command.stdoutText, names, prefix);
    state.controls.push({ label, names, prefix, command_id: command.id, count: names.length });
    persist();
  }
  function capture(build, ordinal) {
    const label = `${build.approved.role}-capture-${ordinal}`;
    const command = execute(build, [path.join(here, "public-inputs.json")], label);
    assert.equal(command.stderrText, "");
    const bytes = fs.readFileSync(path.join(out, command.stdout));
    const retained = path.join(out, "captures", `${label}.json`);
    fs.copyFileSync(path.join(out, command.stdout), retained, fs.constants.COPYFILE_EXCL);
    assert.equal(digest(retained), command.stdout_sha256);
    const record = {
      label,
      role: build.approved.role,
      source_sha: build.approved.source_sha,
      executable_sha256: build.approved.sha256,
      command_id: command.id,
      path: retained,
      sha256: sha(bytes),
      cases: null,
      validated: false,
    };
    state.captures.push(record);
    persist();
    validatePacket(bytes, spec);
    record.cases = 81;
    record.validated = true;
    persist();
    return bytes;
  }
  try {
    assert.equal(process.platform, "linux");
    assert.equal(process.arch, "x64");
    assert.equal(process.versions.node, "24.14.0");
    assert.equal(process.env.BASE_SHA, BASE);
    assert.equal(process.env.HEAD_SHA, HEAD);
    assert.match(process.env.DRIVER_SHA ?? "", /^[a-f0-9]{40}$/u);
    assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1", "no automatic unchanged-source retry");
    workspace = exactRoot(fs.realpathSync(process.env.GITHUB_WORKSPACE));
    driverRoot = exactRoot(path.resolve(here, "../../../.."));
    roots = {
      base: exactRoot(path.join(workspace, "base")),
      head: exactRoot(path.join(workspace, "head")),
    };
    assert.notEqual(roots.base, roots.head);
    assert.notEqual(driverRoot, roots.base);
    assert.notEqual(driverRoot, roots.head);
    assertOrdinaryCompilerEnvironment(process.env);
    spec = loadSpec(here);
    assert.equal(git(driverRoot, ["rev-parse", "HEAD"], "driver-sha"), state.source.driver);
    state.driver_tree = git(driverRoot, ["rev-parse", "HEAD^{tree}"], "driver-tree");
    physicalSnapshot("driver", "before");
    physicalSnapshot("base", "before");
    physicalSnapshot("head", "before");
    const retainedInputs = path.join(out, "inputs");
    state.retained_input_hashes = {};
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      assert(entry.isFile(), "driver package contains only explicit physical source files");
      const original = path.join(here, entry.name),
        retained = path.join(retainedInputs, entry.name);
      fs.copyFileSync(original, retained, fs.constants.COPYFILE_EXCL);
      state.retained_input_hashes[retained] = digest(original);
      assertPhysicalFileDigest(retained, state.retained_input_hashes[retained]);
    }
    const workflow = path.join(driverRoot, ".github/workflows/shipped-profile-measure.yml");
    const retainedWorkflow = path.join(retainedInputs, "workflow.yml");
    fs.copyFileSync(workflow, retainedWorkflow, fs.constants.COPYFILE_EXCL);
    state.retained_input_hashes[retainedWorkflow] = digest(workflow);
    persist();
    run("host-uname", "uname", ["-a"]);
    run("host-cpu", "lscpu", []);
    run("node-version", process.execPath, ["--version"]);
    run(
      "install-compiler",
      "rustup",
      ["toolchain", "install", "1.100.0", "--profile", "minimal", "--target", TRIPLE],
      { timeout: 20 * 60_000 },
    );
    run("apt-update", "sudo", ["apt-get", "update", "-qq"], { timeout: 15 * 60_000 });
    run(
      "install-build-providers",
      "sudo",
      [
        "apt-get",
        "install",
        "-y",
        "--no-install-recommends",
        "build-essential",
        "cmake",
        "pkg-config",
        "binutils",
      ],
      { timeout: 15 * 60_000 },
    );
    run("host-packages", "dpkg-query", ["-W", "gcc", "g++", "binutils", "libc6", "cmake"]);
    cargo = run("cargo-path", "rustup", [
      "which",
      "--toolchain",
      "1.100.0",
      "cargo",
    ]).stdoutText.trim();
    rustc = run("rustc-path", "rustup", [
      "which",
      "--toolchain",
      "1.100.0",
      "rustc",
    ]).stdoutText.trim();
    const cargoVersion = run("cargo-version", cargo, ["--version", "--verbose"]).stdoutText;
    const rustcVersion = run("rustc-version", rustc, ["--version", "--verbose"]).stdoutText;
    assert.match(cargoVersion, /^cargo 1\.100\.0 /mu);
    assert.match(rustcVersion, /^rustc 1\.100\.0 /mu);
    assert.match(rustcVersion, /^host: x86_64-unknown-linux-gnu$/mu);
    const temp = exactRoot(fs.realpathSync(process.env.RUNNER_TEMP));
    targetParent = path.join(
      temp,
      `canon-template-directives-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
    );
    assert(!fs.existsSync(targetParent), "two fresh functional Cargo targets required");
    fs.mkdirSync(targetParent);
    state.target_parent = targetParent;
    persist();

    const baseTests = build("base", "original-tests");
    control(
      baseTests,
      spec.freeze.originalTests.names,
      spec.freeze.originalTests.prefix,
      "base-original-thirteen",
    );
    const baseCapture = build("base", "capture");
    const first = capture(baseCapture, 1),
      second = capture(baseCapture, 2);
    guard("base", "before-old-witness-freeze");
    oldWitness = freezeOldWitness(spec, baseCapture.approved, first, second);
    const witnessFile = path.join(out, "old-witness.json");
    json(witnessFile, {
      ...oldWitness,
      source_tree: BASE_TREE,
      input_sha256: spec.freeze.files["public-inputs.json"],
      capture_paths: state.captures.map((row) => row.path),
      native_acceptance: null,
    });
    state.retained_reports.push({ path: witnessFile, sha256: digest(witnessFile) });
    state.old_witness_frozen = true;
    state.old_witness = { ...oldWitness };
    persist();

    const headTests = build("head", "original-tests");
    control(
      headTests,
      spec.freeze.originalTests.names,
      spec.freeze.originalTests.prefix,
      "head-original-thirteen",
    );
    const headNewTests = build("head", "new-tests");
    control(headNewTests, spec.freeze.newTests.names, "", "head-six-new-controls");
    const headCapture = build("head", "capture");
    for (const index of [1, 2]) {
      const bytes = capture(headCapture, index);
      const comparison = compareHeadPacket(spec, oldWitness, headCapture.approved, bytes);
      const report = path.join(out, "captures", `head-comparison-${index}.json`);
      json(report, comparison);
      state.retained_reports.push({ path: report, sha256: digest(report) });
    }
    assert.equal(state.builds.length, 5);
    assert.equal(state.controls.length, 3);
    assert.equal(state.captures.length, 4);
    assert.equal(state.completed_product_commands.length, 7);
    assert.equal(
      state.captures.reduce((n, row) => n + row.cases, 0),
      324,
    );
    state.functional_complete = true;
    persist();
  } catch (error) {
    state.failures.push({ phase: "functional", error: error.stack ?? String(error) });
    persist();
  } finally {
    inFinally = true;
    const finish = (label, operation) => {
      try {
        operation();
      } catch (error) {
        state.failures.push({ phase: `finally-${label}`, error: error.stack ?? String(error) });
        persist();
      }
    };
    for (const artifact of state.artifacts) {
      // Each side is attempted independently even when the other has changed.
      finish(`execution-${artifact.id}`, () => {
        inside(artifact.target_root, artifact.executable);
        physicalDirectory(path.dirname(artifact.executable));
        artifact.final_execution_sha256 = digest(artifact.executable);
        assertPhysicalFileDigest(artifact.executable, artifact.sha256);
      });
      finish(`retained-${artifact.id}`, () => {
        physicalDirectory(path.dirname(artifact.retained));
        artifact.final_retained_sha256 = digest(artifact.retained);
        assertPhysicalFileDigest(artifact.retained, artifact.sha256);
      });
      finish(`retention-status-${artifact.id}`, () => assert.equal(artifact.retained_ok, true));
    }
    for (const packet of state.captures)
      finish(`capture-${packet.label}`, () => assertPhysicalFileDigest(packet.path, packet.sha256));
    for (const report of state.retained_reports)
      finish(`report-${path.basename(report.path)}`, () =>
        assertPhysicalFileDigest(report.path, report.sha256),
      );
    for (const [file, expected] of Object.entries(state.retained_input_hashes ?? {}))
      finish(`input-${path.basename(file)}`, () => assertPhysicalFileDigest(file, expected));
    if (spec && roots)
      for (const role of ["base", "head"]) finish(role, () => physicalSnapshot(role, "finally"));
    if (spec && driverRoot) finish("driver", () => physicalSnapshot("driver", "finally"));
    for (const command of state.command_outputs)
      for (const stream of ["stdout", "stderr"])
        finish(`raw-${command.id}-${stream}`, () => {
          const file = path.join(out, command[stream]);
          physicalDirectory(path.dirname(file));
          assertPhysicalFileDigest(file, command[`${stream}_sha256`]);
        });
    if (!spec || !roots || !driverRoot)
      state.failures.push({
        phase: "finally-not-reached",
        error: "Full source/driver identity was not established; no qualification credit",
      });
    state.final_custody = state.failures.length === 0;
    state.qualified = state.functional_complete && state.final_custody;
    state.performance_qualified = false;
    state.native_acceptance = null;
    persist();
  }
  assert.equal(
    state.qualified,
    true,
    "functional attempt failed or custody was incomplete; complete and partial evidence retained",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
