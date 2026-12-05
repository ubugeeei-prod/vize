import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { recordedCommand } from "./reused-commands.mjs";
import {
  BASE,
  HEAD,
  BASE_TREE,
  HEAD_TREE,
  EXAMPLE,
  OVERLAY,
  HARNESS,
  TRIPLE,
  GUARDS,
  PAIRS,
  REPS,
  OLD_PACKET_SHA,
  loadSpec,
  validateBuild,
  validateBuildSet,
  validateCapture,
  freezeGuardWitness,
  witnessBytes,
  compareCapture,
  validateObservation,
  verifySchedule,
  physicalDirectory,
  assertPhysicalFileDigest,
  assertOrdinaryCompilerEnvironment,
  sha,
} from "./contract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ORIGINAL_OVERLAY = "crates/vize_canon/examples/canon_template_directive_packets.rs";
const INSTRUMENTED_GUEST = {
  PATH: "/usr/bin:/bin",
  LANG: "C",
  LC_ALL: "C",
  MIMALLOC_RESERVE_OS_MEMORY: "128MiB",
  MIMALLOC_PURGE_DELAY: "-1",
  MIMALLOC_VERBOSE: "1",
  GLIBC_TUNABLES:
    "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2",
};
export function atomic(file, value) {
  const temporary = `${file}.${process.pid}.tmp`,
    descriptor = fs.openSync(temporary, "wx", 0o600);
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
function append(file, value) {
  const descriptor = fs.openSync(file, "a", 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify(value) + "\n");
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
}
const digest = (file) => sha(fs.readFileSync(file));
function root(directory) {
  const resolved = path.resolve(directory);
  physicalDirectory(resolved);
  return resolved;
}
function inside(directory, file) {
  const relative = path.relative(directory, file);
  assert(
    relative &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative),
  );
}
function preserve(executable, target, retained) {
  inside(target, executable);
  physicalDirectory(path.dirname(executable));
  assert(fs.lstatSync(executable).isFile());
  physicalDirectory(path.dirname(retained));
  fs.copyFileSync(executable, retained, fs.constants.COPYFILE_EXCL);
  return { sha256: digest(retained), bytes: fs.statSync(retained).size };
}
function toolReceipt(file) {
  const requested = path.resolve(file),
    resolved = fs.realpathSync(requested),
    links = [];
  let current = path.parse(requested).root;
  for (const part of requested.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    const info = fs.lstatSync(current);
    if (info.isSymbolicLink()) links.push({ path: current, target: fs.readlinkSync(current) });
  }
  assert(fs.lstatSync(resolved).isFile());
  physicalDirectory(path.dirname(resolved));
  const info = fs.statSync(resolved),
    hash = digest(resolved);
  assert.equal(fs.realpathSync(requested), resolved);
  assert.equal(fs.statSync(resolved).size, info.size);
  return { requested, resolved, links, sha256: hash, bytes: info.size, mode: info.mode & 0o777 };
}

export function retainInputs(directory, workflow, out, retainedInputs = new Map()) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    assert(entry.isFile(), "only declared physical input files in cost package");
    const original = path.join(directory, entry.name),
      retained = path.join(out, "inputs", entry.name);
    fs.copyFileSync(original, retained, fs.constants.COPYFILE_EXCL);
    retainedInputs.set(original, digest(original));
    retainedInputs.set(retained, digest(original));
  }
  assert(fs.readFileSync(workflow).equals(fs.readFileSync(path.join(directory, "workflow.yml"))));
  const retainedWorkflow = path.join(out, "inputs", "registered-workflow.yml");
  fs.copyFileSync(workflow, retainedWorkflow, fs.constants.COPYFILE_EXCL);
  retainedInputs.set(workflow, digest(workflow));
  retainedInputs.set(retainedWorkflow, digest(workflow));
  return retainedInputs;
}

export async function main(args = process.argv.slice(2)) {
  assert.deepEqual(args, ["--actions"]);
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.versions.node, "24.14.0");
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1");
  assert.equal(process.env.BASE_SHA, BASE);
  assert.equal(process.env.HEAD_SHA, HEAD);
  const out = root(process.env.CANON_COST_OUT),
    bootstrap = JSON.parse(fs.readFileSync(path.join(out, "bootstrap.json")));
  assert.equal(bootstrap.run_id, process.env.GITHUB_RUN_ID);
  assert.equal(bootstrap.attempt, "1");
  assert(Number.isSafeInteger(bootstrap.epoch_ms));
  assert(!fs.existsSync(path.join(out, "state.json")), "fresh output; no retry");
  const started = bootstrap.epoch_ms,
    coreDeadline = started + 270 * 60_000,
    finalDeadline = started + 300 * 60_000;
  assert(Date.now() >= started && Date.now() < coreDeadline);
  for (const directory of [
    "commands",
    "binaries",
    "captures",
    "witnesses",
    "counters",
    "metadata",
    "inputs",
  ])
    fs.mkdirSync(path.join(out, directory));
  const state = {
    schema: 1,
    source: { base: BASE, head: HEAD, driver: process.env.DRIVER_SHA },
    scope:
      "full public Canon assembly on supplied diagnostics; no fresh backend/LSP/caller-drop/ship qualification",
    expected: {
      conditions: 324,
      normal_processes: 20088,
      instrumented_processes: 3888,
      total_measurements: 23976,
    },
    deadlines: {
      bootstrap_ms: started,
      core_ms: coreDeadline,
      final_ms: finalDeadline,
      job_minutes: 330,
    },
    snapshots: [],
    artifacts: [],
    builds: [],
    captures: [],
    witnesses: [],
    boundary_proofs: [],
    reports: [],
    requested_measurements: 0,
    completed_measurements: 0,
    completed_pairs: { time: 0, alloc: 0, ir: 0 },
    completed_commands: 0,
    failures: [],
    counter_holds: [],
    protocol_complete: false,
    final_custody: false,
    performance_qualified: false,
    native_acceptance: null,
    whole_canon_completion: false,
  };
  const persist = () => atomic(path.join(out, "state.json"), state);
  persist();
  let ordinal = 0,
    inFinally = false,
    spec,
    driverRoot,
    roots,
    cargo,
    rustc,
    targetParent,
    canonicalOut;
  const commandOutputs = [],
    allRows = { time: [], alloc: [], ir: [] },
    overlays = { base: {}, head: {} },
    witnesses = {};
  const stableInputs = new Map(),
    stableOutputs = new Map(),
    toolFiles = new Map(),
    variants = [];
  const requestedMeasurements = new Map(),
    validatedMeasurements = new Set();
  function run(
    label,
    executable,
    argv,
    { cwd = process.env.GITHUB_WORKSPACE, env = {}, timeout = 300_000, allowFailure = false } = {},
  ) {
    const remaining = (inFinally ? finalDeadline : coreDeadline) - Date.now();
    assert(remaining > 10_000, "deadline: retain incomplete cells, never shorten the schedule");
    timeout = Math.min(timeout, remaining - 10_000);
    const id = ++ordinal,
      stem = `${String(id).padStart(6, "0")}-${label}`;
    const allowed = new Set([
      "CANON_FUNCTIONAL_OUT",
      "CARGO_TARGET_DIR",
      "CARGO_INCREMENTAL",
      "CARGO_TERM_COLOR",
      "RUSTC",
      "RUSTUP_TOOLCHAIN",
      "CARGO_BUILD_JOBS",
      "PYTHONDONTWRITEBYTECODE",
      "PATH",
      "LANG",
      "LC_ALL",
      "MIMALLOC_RESERVE_OS_MEMORY",
      "MIMALLOC_PURGE_DELAY",
      "MIMALLOC_VERBOSE",
      "GLIBC_TUNABLES",
      "VIZE_INSTRUCTION_COUNTS",
    ]);
    assert(Object.keys(env).every((name) => allowed.has(name)));
    const request = {
      id,
      label,
      inner_executable: executable,
      inner_args: argv,
      cwd,
      env_overrides: env,
      timeout_ms: timeout,
    };
    atomic(path.join(out, "commands", `${stem}.request.json`), request);
    const wrapper = [
      "--signal=TERM",
      "--kill-after=10s",
      `${Math.max(1, Math.floor(timeout / 1000))}s`,
      executable,
      ...argv,
    ];
    const result = recordedCommand(path.join(out, "commands"), stem, "/usr/bin/timeout", wrapper, {
      cwd,
      env: { ...process.env, ...env },
      timeout: timeout + 10_000,
    });
    const record = {
      ...request,
      ...result.row,
      stdout: `commands/${result.row.stdout}`,
      stderr: `commands/${result.row.stderr}`,
    };
    atomic(path.join(out, "commands", `${stem}.json`), record);
    commandOutputs.push(record);
    append(path.join(out, "completed-commands.jsonl"), record);
    state.completed_commands = commandOutputs.length;
    state.last_command_id = id;
    persist();
    if (!allowFailure)
      assert(
        record.status === 0 && !record.signal && !record.error,
        `failed ${label}; raw evidence retained`,
      );
    return { ...record, stdoutText: result.stdout, stderrText: result.stderr };
  }
  function git(directory, args, label) {
    return run(label, "git", ["-C", directory, ...args], { timeout: 60_000 }).stdoutText.trim();
  }
  function snapshot(role, phase) {
    const directory = role === "driver" ? driverRoot : roots[role];
    root(directory);
    const expected = role === "driver" ? state.source.driver : role === "base" ? BASE : HEAD;
    const selected =
      role === "driver" ? [] : Object.keys(spec.canonicalFreeze.selectedSources[role]);
    const allowed = role === "driver" ? {} : overlays[role];
    const command = run(
      `physical-${role}-${phase}`,
      "python3",
      [
        path.join(here, "reused-physical-custody.py"),
        "capture",
        directory,
        expected,
        JSON.stringify(allowed),
        JSON.stringify(selected),
      ],
      { env: { PYTHONDONTWRITEBYTECODE: "1" }, timeout: 180_000 },
    );
    assert.equal(command.stderrText, "");
    const receipt = JSON.parse(command.stdoutText);
    assert.equal(receipt.root, directory);
    assert.equal(receipt.head, expected);
    assert.equal(
      receipt.tree,
      role === "driver" ? state.driver_tree : role === "base" ? BASE_TREE : HEAD_TREE,
    );
    assert.equal(receipt.sparseAbsent, 0);
    assert.equal(receipt.entries.length, receipt.trackedFilesRead + receipt.unpopulatedGitlinks);
    for (const entry of receipt.selected) {
      const wanted = spec.canonicalFreeze.selectedSources[role][entry.path];
      if (wanted === null) assert.equal(entry.state, "expected-absent");
      else assertPhysicalFileDigest(path.join(directory, entry.path), wanted);
    }
    root(directory);
    assert.equal(
      git(directory, ["rev-parse", "--show-toplevel"], `actual-root-${role}-${phase}`),
      directory,
    );
    const { entries, ...small } = receipt;
    state.snapshots.push({
      role,
      phase,
      command_id: command.id,
      receipt_sha256: command.stdout_sha256,
      ...small,
    });
    persist();
  }
  function allSources(phase) {
    for (const role of ["driver", "base", "head"]) snapshot(role, phase);
  }
  function checkArtifact(item) {
    assertPhysicalFileDigest(item.executable, item.sha256);
    assertPhysicalFileDigest(item.retained, item.sha256);
  }
  function checkInputs() {
    for (const [file, hash] of stableInputs) assertPhysicalFileDigest(file, hash);
  }
  function harvest(command, role, flavor, target) {
    const rows = [],
      bad = [],
      retention = [];
    for (const line of command.stdoutText.split("\n").filter((s) => s.startsWith("{"))) {
      try {
        rows.push(JSON.parse(line));
      } catch (error) {
        bad.push(String(error));
      }
    }
    for (const row of rows.filter(
      (r) => r.reason === "compiler-artifact" && typeof r.executable === "string",
    )) {
      const id = `${role}-${flavor}-${state.artifacts.length + 1}`;
      const item = {
        id,
        role,
        flavor,
        command_id: command.id,
        target_root: target,
        executable: row.executable,
        retained: path.join(out, "binaries", `${id}.elf`),
        artifact: row,
        retained_ok: false,
      };
      state.artifacts.push(item);
      persist();
      try {
        Object.assign(item, preserve(item.executable, target, item.retained));
        checkArtifact(item);
        item.retained_ok = true;
      } catch (error) {
        item.retention_error = String(error);
        retention.push(String(error));
      }
      atomic(path.join(out, "binaries", `${id}.json`), item);
      persist();
    }
    assert.equal(command.status, 0);
    assert.equal(command.signal, null);
    assert.equal(command.error, null);
    assert.deepEqual(bad, []);
    assert.deepEqual(retention, []);
    return rows;
  }
  function build(role, flavor) {
    if (role === "head")
      assert(
        witnesses.vue && witnesses["script-guard-disabled"],
        "old guards before head COST build",
      );
    allSources(`before-build-${role}-${flavor}`);
    const id = `${role}-${flavor}`,
      target = path.join(targetParent, id);
    assert(!fs.existsSync(target));
    fs.mkdirSync(target);
    const args = [
      "rustc",
      "--locked",
      "--profile",
      "ci-opt",
      "--target",
      TRIPLE,
      "-p",
      "vize_canon",
      "--example",
      EXAMPLE,
      "--message-format=json-render-diagnostics",
      "-vv",
    ];
    if (flavor === "instrumented") args.push("--features", "davinci_harness/instruction-counts");
    args.push("--", "--check-cfg", "cfg(canon_assembly_instrumented)");
    if (flavor === "instrumented") args.push("--cfg", "canon_assembly_instrumented");
    const command = run(`build-${id}`, cargo, args, {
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
    const rows = harvest(command, role, flavor, target);
    const candidates = state.artifacts.filter(
      (a) => a.command_id === command.id && a.artifact.target?.name === EXAMPLE,
    );
    assert.equal(candidates.length, 1);
    const item = candidates[0];
    const commands = command.stderrText
      .split("\n")
      .filter((s) => s.includes("Running `") && s.includes(`--crate-name ${EXAMPLE} `));
    assert.equal(commands.length, 1);
    const approved = validateBuild(
      spec,
      {
        id,
        role,
        flavor,
        source_sha: role === "base" ? BASE : HEAD,
        source_tree: role === "base" ? BASE_TREE : HEAD_TREE,
        source_root: roots[role],
        target_root: target,
        executable: item.executable,
        retained: item.retained,
        rustc_path: rustc,
      },
      rows,
      commands[0],
      fs.readFileSync(item.retained),
    );
    item.validated = true;
    const build = { approved, item, rows };
    state.builds.push({ ...approved, command_id: command.id, retained_id: item.id });
    persist();
    return build;
  }
  function execute(build, args, label, { mode, environment = {}, allowFailure = false } = {}) {
    checkInputs();
    checkArtifact(build.item);
    const command = run(label, build.approved.executable, args, {
      cwd: roots[build.approved.role],
      env: environment,
      timeout: 300_000,
      allowFailure,
    });
    checkArtifact(build.item);
    checkInputs();
    return command;
  }
  function capture(build, guard, index) {
    const command = execute(
      build,
      ["capture", path.join(here, "reused-public-inputs.json"), guard],
      `capture-${build.approved.id}-${guard}-${index}`,
    );
    const bytes = fs.readFileSync(path.join(out, command.stdout));
    validateCapture(spec, guard, bytes);
    const retained = path.join(out, "captures", `${build.approved.id}-${guard}-${index}.json`);
    fs.copyFileSync(path.join(out, command.stdout), retained, fs.constants.COPYFILE_EXCL);
    stableOutputs.set(retained, sha(bytes));
    state.captures.push({
      build: build.approved.id,
      guard,
      index,
      command_id: command.id,
      path: retained,
      sha256: sha(bytes),
      rows: 81,
    });
    persist();
    return bytes;
  }
  function boundary(build) {
    const nm = run(`nm-${build.approved.id}`, "/usr/bin/nm", [
      "-S",
      "-n",
      "--defined-only",
      "--demangle",
      build.approved.executable,
    ]);
    const asm = run(
      `objdump-${build.approved.id}`,
      "/usr/bin/objdump",
      ["-d", "-w", "-C", "--no-show-raw-insn", build.approved.executable],
      { timeout: 180_000 },
    );
    const args = [
      path.join(here, "boundary.py"),
      build.approved.executable,
      path.join(out, nm.stdout),
      path.join(out, asm.stdout),
      build.approved.sha256,
    ];
    if (build.approved.flavor === "instrumented") {
      const rows = build.rows.filter(
        (r) =>
          r.reason === "build-script-executed" &&
          r.package_id?.endsWith("#valgrind-requests@1.2.0"),
      );
      assert.equal(rows.length, 1);
      inside(build.approved.target_root, rows[0].out_dir);
      const bindings = path.join(rows[0].out_dir, "bindings.rs");
      physicalDirectory(path.dirname(bindings));
      assert(fs.lstatSync(bindings).isFile());
      const retained = path.join(out, "metadata", `${build.approved.id}-bindings.rs`);
      fs.copyFileSync(bindings, retained, fs.constants.COPYFILE_EXCL);
      stableOutputs.set(retained, digest(retained));
      args.push(retained);
    }
    const proof = run(`boundary-${build.approved.id}`, "python3", args, {
      env: { PYTHONDONTWRITEBYTECODE: "1" },
    });
    const value = JSON.parse(proof.stdoutText);
    assert.equal(value.elfSha256, build.approved.sha256);
    if (build.approved.flavor === "instrumented") assert(value.instrumentedChains.length > 0);
    const file = path.join(out, "metadata", `${build.approved.id}-boundary.json`);
    atomic(file, value);
    stableInputs.set(file, digest(file));
    state.boundary_proofs.push({
      build: build.approved.id,
      command_id: proof.id,
      path: file,
      sha256: digest(file),
      ...value,
    });
    persist();
  }
  // Full setup/orchestration and finally are below. No top-level import builds
  // or executes products; all actions remain behind explicit --actions.
  try {
    assertOrdinaryCompilerEnvironment(process.env);
    assert(!process.env.VIZE_INSTRUCTION_COUNTS);
    for (const name of Object.keys(process.env))
      assert(
        !name.startsWith("MIMALLOC_") && name !== "GLIBC_TUNABLES",
        "ordinary native environment must remain ordinary",
      );
    driverRoot = root(path.resolve(here, "../../../.."));
    const workspace = root(fs.realpathSync(process.env.GITHUB_WORKSPACE));
    roots = { base: root(path.join(workspace, "base")), head: root(path.join(workspace, "head")) };
    assert.notEqual(roots.base, roots.head);
    assert.notEqual(driverRoot, roots.base);
    assert.notEqual(driverRoot, roots.head);
    spec = loadSpec(here);
    assert.equal(git(driverRoot, ["rev-parse", "HEAD"], "driver-head"), state.source.driver);
    state.driver_tree = git(driverRoot, ["rev-parse", "HEAD^{tree}"], "driver-tree");
    allSources("initial");
    const workflow = path.join(driverRoot, ".github/workflows/shipped-profile-measure.yml");
    retainInputs(here, workflow, out, stableInputs);
    canonicalOut = path.join(out, "canonical-functional");
    fs.mkdirSync(canonicalOut);
    const canonical = path.join(
      driverRoot,
      "tools/benchmarks/scripts/canon-template-directive-functional",
    );
    for (const [name, hash] of Object.entries(spec.canonicalFreeze.files))
      assertPhysicalFileDigest(path.join(canonical, name), hash);
    run(
      "canonical-functional",
      process.execPath,
      [path.join(canonical, "controller.mjs"), "--actions"],
      { env: { CANON_FUNCTIONAL_OUT: canonicalOut }, timeout: 150 * 60_000 },
    );
    const canonicalState = JSON.parse(fs.readFileSync(path.join(canonicalOut, "state.json")));
    assert.equal(canonicalState.qualified, true);
    assert.equal(canonicalState.functional_complete, true);
    assert.equal(canonicalState.final_custody, true);
    assert.deepEqual(canonicalState.failures, []);
    assert.equal(canonicalState.source.base, BASE);
    assert.equal(canonicalState.source.head, HEAD);
    assert.equal(canonicalState.source.driver, state.source.driver);
    assert.deepEqual(
      canonicalState.controls.map((c) => c.count),
      [13, 13, 6],
    );
    assert.equal(canonicalState.captures.length, 4);
    for (const capture of canonicalState.captures)
      assertPhysicalFileDigest(capture.path, OLD_PACKET_SHA);
    for (const item of canonicalState.artifacts) {
      checkArtifact(item);
      state.artifacts.push({ ...item, kind: "canonical-functional", validated: true });
    }
    state.canonical_functional = {
      path: path.join(canonicalOut, "state.json"),
      sha256: digest(path.join(canonicalOut, "state.json")),
      actual_tests: [13, 13, 6],
      complete_vectors: 324,
    };
    persist();
    for (const role of ["base", "head"])
      overlays[role][ORIGINAL_OVERLAY] = path.join(canonical, "capture.rs");
    run(
      "install-ir-providers",
      "sudo",
      ["apt-get", "install", "-y", "--no-install-recommends", "valgrind", "libclang-dev"],
      { timeout: 20 * 60_000 },
    );
    run("providers", "dpkg-query", ["-W", "valgrind", "binutils", "libc6", "libclang-dev"]);
    run("valgrind-version", "/usr/bin/valgrind", ["--version"]);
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
    assert.match(
      run("rustc-version", rustc, ["--version", "--verbose"]).stdoutText,
      /^rustc 1\.100\.0 /mu,
    );
    assert.match(
      run("cargo-version", cargo, ["--version", "--verbose"]).stdoutText,
      /^cargo 1\.100\.0 /mu,
    );
    for (const file of [
      process.execPath,
      cargo,
      rustc,
      "/usr/bin/nm",
      "/usr/bin/objdump",
      "/usr/bin/timeout",
      "/usr/bin/valgrind",
      "/usr/include/valgrind/callgrind.h",
    ]) {
      toolFiles.set(file, toolReceipt(file));
    }
    state.tool_receipts = [...toolFiles.values()].map((before) => ({ before }));
    persist();
    targetParent = path.join(
      root(fs.realpathSync(process.env.RUNNER_TEMP)),
      `canon-public-assembly-${process.env.GITHUB_RUN_ID}-1`,
    );
    assert(!fs.existsSync(targetParent));
    fs.mkdirSync(targetParent);
    state.target_parent = targetParent;
    persist();
    for (const role of ["base", "head"]) {
      snapshot(role, "before-cost-overlays");
      const example = path.join(roots[role], OVERLAY),
        harness = path.join(roots[role], HARNESS);
      assert(!fs.existsSync(example));
      physicalDirectory(path.dirname(example));
      const original = run(`original-harness-${role}`, "git", [
        "-C",
        roots[role],
        "show",
        `${role === "base" ? BASE : HEAD}:${HARNESS}`,
      ]).stdoutText;
      assert.equal(original, fs.readFileSync(harness, "utf8"));
      fs.copyFileSync(path.join(here, "cost.rs"), example, fs.constants.COPYFILE_EXCL);
      fs.writeFileSync(harness, fs.readFileSync(path.join(here, "harness-lib-overlay.rs")));
      overlays[role][OVERLAY] = path.join(here, "cost.rs");
      overlays[role][HARNESS] = path.join(here, "harness-lib-overlay.rs");
    }
    const oldNormal = build("base", "normal");
    variants.push(oldNormal);
    for (const guard of GUARDS) {
      const first = capture(oldNormal, guard, 1),
        second = capture(oldNormal, guard, 2);
      const token = freezeGuardWitness(spec, oldNormal.approved, guard, first, second);
      const file = path.join(out, "witnesses", `${guard}.json`);
      fs.writeFileSync(file, witnessBytes(token), { flag: "wx", mode: 0o600 });
      const descriptor = fs.openSync(file, "r");
      try {
        fs.fsyncSync(descriptor);
      } finally {
        fs.closeSync(descriptor);
      }
      stableInputs.set(file, token.sha256);
      witnesses[guard] = { token, file };
      state.witnesses.push({
        guard,
        path: file,
        sha256: token.sha256,
        source: BASE,
        old_build: oldNormal.approved.sha256,
      });
      persist();
    }
    variants.push(
      build("head", "normal"),
      build("base", "instrumented"),
      build("head", "instrumented"),
    );
    validateBuildSet(variants.map((v) => v.approved));
    for (const build of variants) {
      if (build !== oldNormal)
        for (const guard of GUARDS)
          for (const repeat of [1, 2])
            compareCapture(
              spec,
              build.approved,
              witnesses[guard].token,
              capture(build, guard, repeat),
            );
      boundary(build);
    }
    assert.equal(state.boundary_proofs.length, 4);
    for (const mode of ["ir", "alloc", "time"]) {
      allSources(`before-${mode}-measurements`);
      checkInputs();
      for (const [condition_index, condition] of spec.conditions.entries())
        for (let repetition = 0; repetition < (mode === "time" ? PAIRS : REPS); repetition++) {
          const first = repetition % 2 ? "head" : "base",
            row = { condition_index, condition, repetition, mode, first };
          for (const role of [first, first === "base" ? "head" : "base"]) {
            const variant = variants.find(
              (v) =>
                v.approved.role === role &&
                v.approved.flavor === (mode === "time" ? "normal" : "instrumented"),
            );
            const witness = witnesses[condition.guard],
              label = `measure-${mode}-${condition_index}-${repetition}-${role}`;
            const argv = [
              "measure",
              path.join(here, "reused-public-inputs.json"),
              String(condition.index),
              condition.guard,
              mode,
              condition.thermal,
              witness.file,
              witness.token.sha256,
            ];
            const measurementKey = `${mode}:${condition_index}:${repetition}:${role}`;
            assert(!requestedMeasurements.has(measurementKey));
            const attempt = {
              key: measurementKey,
              mode,
              condition_index,
              condition,
              repetition,
              role,
              label,
              executable: variant.approved.executable,
              elf_sha256: variant.approved.sha256,
              state: "requested",
              requested_at: new Date().toISOString(),
            };
            requestedMeasurements.set(measurementKey, attempt);
            append(path.join(out, "measurement-attempts.jsonl"), attempt);
            state.requested_measurements++;
            state.current_measurement = attempt;
            persist();
            let command;
            if (mode === "ir") {
              checkInputs();
              checkArtifact(variant.item);
              const counter = path.join(out, "counters", `${label}.callgrind`);
              assert(!fs.existsSync(counter));
              command = run(
                label,
                "/usr/bin/valgrind",
                [
                  "--tool=callgrind",
                  "--instr-atstart=no",
                  "--cache-sim=no",
                  "--branch-sim=no",
                  "--error-exitcode=97",
                  `--callgrind-out-file=${counter}`,
                  variant.approved.executable,
                  ...argv,
                ],
                {
                  cwd: roots[role],
                  env: { ...INSTRUMENTED_GUEST, VIZE_INSTRUCTION_COUNTS: "1" },
                  timeout: 300_000,
                  allowFailure: true,
                },
              );
              Object.assign(attempt, {
                state: "process-returned",
                command_id: command.id,
                status: command.status,
                signal: command.signal,
                error: command.error,
              });
              append(path.join(out, "measurement-attempts.jsonl"), attempt);
              persist();
              assert(
                command.status === 0 && !command.signal && !command.error,
                "measurement failed; actual attempted process/raw retained",
              );
              checkArtifact(variant.item);
              checkInputs();
              const present = fs
                .readdirSync(path.dirname(counter))
                .filter(
                  (n) => n === path.basename(counter) || n.startsWith(path.basename(counter) + "."),
                );
              assert.deepEqual(
                present,
                [path.basename(counter)],
                "missing/duplicate/PID/split dumps refuse",
              );
              stableOutputs.set(counter, digest(counter));
              const proof = state.boundary_proofs.find((p) => p.build === variant.approved.id);
              const count = run(
                `parse-${label}`,
                "python3",
                [
                  path.join(here, "counter.py"),
                  counter,
                  path.join(out, command.stderr),
                  proof.path,
                  variant.approved.sha256,
                ],
                { env: { PYTHONDONTWRITEBYTECODE: "1" } },
              );
              const parsed = JSON.parse(count.stdoutText);
              assert(Number.isSafeInteger(parsed.count) && parsed.count > 0);
              assert(Number.isSafeInteger(parsed.pid) && parsed.pid > 0);
              command.instructions = parsed.count;
              command.counter = counter;
              command.guest_pid = parsed.pid;
            } else {
              command = execute(variant, argv, label, {
                mode,
                environment: mode === "alloc" ? INSTRUMENTED_GUEST : {},
                allowFailure: true,
              });
              Object.assign(attempt, {
                state: "process-returned",
                command_id: command.id,
                status: command.status,
                signal: command.signal,
                error: command.error,
              });
              append(path.join(out, "measurement-attempts.jsonl"), attempt);
              persist();
              assert(
                command.status === 0 && !command.signal && !command.error,
                "measurement failed; actual attempted process/raw retained",
              );
            }
            const value = validateObservation(
              spec,
              variant.approved,
              witness.token,
              condition,
              mode,
              fs.readFileSync(path.join(out, command.stdout)),
            );
            row[role] = {
              role,
              build: variant.approved.id,
              source_sha: variant.approved.source_sha,
              elf_sha256: variant.approved.sha256,
              command_id: command.id,
              observation: value,
              ...(mode === "ir"
                ? {
                    instructions: command.instructions,
                    counter: command.counter,
                    guest_pid: command.guest_pid,
                  }
                : {}),
            };
            append(path.join(out, "observations.jsonl"), {
              condition_index,
              repetition,
              mode,
              ...row[role],
            });
            validatedMeasurements.add(measurementKey);
            attempt.state = "validated";
            append(path.join(out, "measurement-attempts.jsonl"), attempt);
            state.completed_measurements++;
            persist();
          }
          allRows[mode].push(row);
          append(path.join(out, `${mode}.jsonl`), row);
          state.completed_pairs[mode]++;
          persist();
        }
      verifySchedule(allRows[mode], spec, mode);
    }
    assert.equal(state.completed_measurements, 23976);
    const summary = [];
    const median = (values) => {
      const a = [...values].sort((a, b) => a - b);
      return a[(a.length - 1) >> 1];
    };
    for (const [index, condition] of spec.conditions.entries()) {
      const entry = { condition, exact: {}, native_wall: {} };
      for (const mode of ["ir", "alloc"]) {
        const rows = allRows[mode].filter((r) => r.condition_index === index),
          byRole = {};
        for (const role of ["base", "head"]) {
          const values = rows.map((r) =>
            mode === "ir" ? r[role].instructions : r[role].observation.allocation,
          );
          if (values.some((v) => JSON.stringify(v) !== JSON.stringify(values[0])))
            state.counter_holds.push({ index, condition, mode, role, nondeterministic: values });
          byRole[role] = values;
        }
        const before = byRole.base[0],
          after = byRole.head[0];
        if (mode === "ir" ? after > before : Object.keys(before).some((k) => after[k] > before[k]))
          state.counter_holds.push({ index, condition, mode, before, after });
        entry.exact[mode] = byRole;
      }
      const rows = allRows.time.filter((r) => r.condition_index === index),
        ratios = rows.map((r) => r.head.observation.elapsedNs / r.base.observation.elapsedNs);
      entry.native_wall = {
        pairs: 31,
        paired_ratio_median: median(ratios),
        paired_ratios: ratios,
        head_slower_pairs: ratios.filter((r) => r > 1).length,
        base_ns: rows.map((r) => r.base.observation.elapsedNs),
        head_ns: rows.map((r) => r.head.observation.elapsedNs),
        acceptance: "root review required; no tolerance/adaptive confirmation",
      };
      summary.push(entry);
    }
    const summaryFile = path.join(out, "summary.json");
    atomic(summaryFile, { scope: state.scope, rows: summary, counter_holds: state.counter_holds });
    stableOutputs.set(summaryFile, digest(summaryFile));
    state.summary = { path: summaryFile, sha256: digest(summaryFile) };
    state.protocol_complete = true;
    persist();
  } catch (error) {
    state.failures.push({ phase: "setup-or-collection", error: error.stack ?? String(error) });
    persist();
  } finally {
    inFinally = true;
    const remaining = [];
    if (spec)
      for (const mode of ["ir", "alloc", "time"])
        for (const [condition_index, condition] of spec.conditions.entries())
          for (let repetition = 0; repetition < (mode === "time" ? PAIRS : REPS); repetition++)
            for (const role of repetition % 2 ? ["head", "base"] : ["base", "head"]) {
              const key = `${mode}:${condition_index}:${repetition}:${role}`;
              if (!validatedMeasurements.has(key))
                remaining.push({
                  key,
                  mode,
                  condition_index,
                  condition,
                  repetition,
                  role,
                  state: requestedMeasurements.has(key)
                    ? "requested-but-unvalidated"
                    : "not-requested",
                  attempt: requestedMeasurements.get(key) ?? null,
                });
            }
    const remainingFile = path.join(out, "remaining-schedule.json");
    atomic(remainingFile, {
      expected: 23976,
      requested: requestedMeasurements.size,
      validated: validatedMeasurements.size,
      remaining,
      scope:
        "Requested/failed/unvalidated processes are retained as attempted, never called zero execution or a smaller completed schedule.",
    });
    stableOutputs.set(remainingFile, digest(remainingFile));
    state.input_hashes = Object.fromEntries(stableInputs);
    state.output_hashes = Object.fromEntries(stableOutputs);
    state.completed_command_journal = "completed-commands.jsonl";
    persist();
    const finish = (label, fn) => {
      try {
        fn();
      } catch (error) {
        state.failures.push({ phase: `finally-${label}`, error: error.stack ?? String(error) });
        persist();
      }
    };
    for (const item of state.artifacts) {
      finish(`actual-${item.id}`, () => {
        item.final_execution_sha256 = digest(item.executable);
        assertPhysicalFileDigest(item.executable, item.sha256);
      });
      finish(`retained-${item.id}`, () => {
        item.final_retained_sha256 = digest(item.retained);
        assertPhysicalFileDigest(item.retained, item.sha256);
        assert(item.retained_ok);
      });
    }
    for (const [file, hash] of stableInputs)
      finish(`input-${path.basename(file)}`, () => assertPhysicalFileDigest(file, hash));
    for (const [file, hash] of stableOutputs)
      finish(`output-${path.basename(file)}`, () => assertPhysicalFileDigest(file, hash));
    for (const [file, receipt] of toolFiles)
      finish(`tool-${path.basename(file)}`, () => {
        const after = toolReceipt(file);
        state.tool_receipts.find((r) => r.before.requested === file).after = after;
        assert.deepEqual(after, receipt);
      });
    if (spec && driverRoot && roots)
      for (const role of ["base", "head", "driver"])
        finish(`physical-${role}`, () => snapshot(role, "finally"));
    else
      state.failures.push({
        phase: "finally-not-reached",
        error: "full source/driver identity was not established",
      });
    for (const command of commandOutputs)
      for (const stream of ["stdout", "stderr"])
        finish(`raw-${command.id}-${stream}`, () =>
          assertPhysicalFileDigest(path.join(out, command[stream]), command[`${stream}_sha256`]),
        );
    if (canonicalOut && fs.existsSync(path.join(canonicalOut, "state.json")))
      finish("canonical-report", () =>
        assertPhysicalFileDigest(
          state.canonical_functional.path,
          state.canonical_functional.sha256,
        ),
      );
    state.incomplete = !state.protocol_complete;
    state.remaining_measurements = 23976 - state.completed_measurements;
    state.remaining_schedule = {
      next_mode: ["ir", "alloc", "time"].find(
        (m) => state.completed_pairs[m] < (m === "time" ? 324 * 31 : 324 * 3),
      ),
      completed_pairs: state.completed_pairs,
      note: "Complete fixed conditions remain in frozen input/spec; no omitted cell becomes zero or a smaller campaign.",
    };
    state.final_custody = state.failures.length === 0;
    state.finished_at = new Date().toISOString();
    state.bounded_api_counter_qualified =
      state.protocol_complete && state.final_custody && state.counter_holds.length === 0;
    state.performance_qualified = false;
    state.native_acceptance = null;
    persist();
  }
  assert(
    state.protocol_complete && state.final_custody,
    "incomplete or failed campaign; all partial evidence retained",
  );
  assert.equal(
    state.counter_holds.length,
    0,
    "all exact counter refusals remain failures; no tolerance",
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
