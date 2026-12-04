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
  TRIPLE,
  PAIRS,
  VARIANTS,
  OVERLAYS,
  sha,
  assertPhysicalFileDigest,
  loadSpec,
  parseOneJSON,
  validateBuild,
  validateBuildSet,
  validateCapture,
  validateObservation,
  validateSchedule,
  validateCompleteDataset,
  assertRustControl,
} from "./contract.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = "export default { vue: { experimentals: { patternedTemplate: true } } };\n";
const sourceFiles = [
  "Cargo.toml",
  "Cargo.lock",
  ".cargo/config.toml",
  ".cargo/config",
  "crates/vize_maestro/src/ide/context.rs",
  "davinci/vize_l1/src/container/vue.rs",
  "davinci/vize_l1/src/container/vue/directive_values.rs",
  "davinci/vize_l1/tests/open_tag_directive_values.rs",
  "crates/vize_maestro/tests/root_match_context_packets.rs",
  "crates/vize_maestro/tests/fixtures/root-match-context-20261205/original-context-packets.json",
];
const json = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const digest = (file) => sha(fs.readFileSync(file));
function absolute(value) {
  assert(value && path.isAbsolute(value));
  return fs.realpathSync(value);
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b),
    at = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2;
}
function cargoRows(text) {
  return text
    .split("\n")
    .filter((s) => s.startsWith("{"))
    .map((s) => JSON.parse(s));
}

export async function main() {
  assert.deepEqual(
    process.argv.slice(2),
    ["--actions"],
    "only an explicitly reviewed --actions run may build or measure",
  );
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(process.env.BASE_SHA, BASE);
  assert.equal(process.env.HEAD_SHA, HEAD);
  assert.match(process.env.DRIVER_SHA ?? "", /^[a-f0-9]{40}$/u);
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, "1", "no unchanged-source measurement reruns");
  const workspace = absolute(process.env.GITHUB_WORKSPACE);
  const driverRoot = absolute(path.resolve(here, "../../../.."));
  const roots = {
    base: absolute(path.join(workspace, "base")),
    head: absolute(path.join(workspace, "head")),
  };
  const out = process.env.ROOT_MATCH_OUT;
  assert(out && path.isAbsolute(out));
  assert(!fs.existsSync(out) || fs.readdirSync(out).length === 0, "fresh output required");
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(path.join(out, "commands"));
  const spec = loadSpec(here);
  const state = {
    schema: 1,
    scope: "public IdeContext::new request construction only",
    source: { base: BASE, head: HEAD, driver: process.env.DRIVER_SHA },
    expected: {
      conditions: 108,
      normal_pairs: 3348,
      normal_processes: 6696,
      instrumented_processes: 216,
    },
    campaign_deadline_minutes: 300,
    protocol_complete: false,
    acceptance: "not-assessed",
    measured_processes: 0,
    source_controls: [],
    builds: [],
    captures: [],
    source_snapshots: [],
    driver_snapshots: [],
    command_journal: "commands/commands.jsonl",
    failures: [],
    final_custody: false,
  };
  const commands = [],
    variants = [],
    before = {},
    after = {};
  const campaignDeadline = performance.now() + 300 * 60_000;
  let overlay = false,
    ordinal = 0,
    cargo,
    rustc,
    project,
    inFinally = false;
  const persist = () => json(path.join(out, "state.json"), state);
  persist();
  function run(label, program, args, { cwd = workspace, env = {}, timeout = 30 * 60_000 } = {}) {
    if (!inFinally) {
      const remaining = Math.floor(campaignDeadline - performance.now());
      assert(
        remaining > 0,
        "campaign deadline reached; retain partial evidence and reserve final custody/upload time",
      );
      timeout = Math.min(timeout, remaining);
    }
    const id = ++ordinal,
      stem = `${String(id).padStart(6, "0")}-${label.replace(/[^a-z0-9-]/giu, "-")}`;
    // Reused recorder fsyncs exact argv/cwd/start before spawning. An external
    // hard kill leaves that unfinished start and the actual streaming outputs.
    const captured = recordedCommand(path.join(out, "commands"), stem, program, args, {
      cwd,
      env: { ...process.env, ...env },
      timeout,
    });
    const record = {
      id,
      label,
      program,
      args,
      cwd,
      env,
      start: captured.row.started_at,
      end: captured.row.ended_at,
      status: captured.row.status ?? null,
      signal: captured.row.signal ?? null,
      error: captured.row.error,
      stdout: `commands/${captured.row.stdout}`,
      stderr: `commands/${captured.row.stderr}`,
      stdout_sha256: captured.row.stdout_sha256,
      stderr_sha256: captured.row.stderr_sha256,
    };
    commands.push(record);
    json(path.join(out, "commands", `${stem}.json`), record);
    fs.appendFileSync(path.join(out, "completed-commands.jsonl"), JSON.stringify(record) + "\n");
    const response = {
      ...record,
      stdoutText: captured.stdout,
      stderrText: captured.stderr,
    };
    if (record.status !== 0 || record.signal || record.error)
      throw new Error(`command ${id} ${label} failed; raw outputs retained`);
    return response;
  }
  function git(root, args, label) {
    return run(label, "git", ["-C", root, ...args], { timeout: 60_000 }).stdoutText.trim();
  }
  function physicalSnapshot(root, expected, phase, role, overlayPaths = {}, selected = []) {
    const r = run(
      `physical-${phase}-${role}`,
      "python3",
      [
        path.join(here, "physical-custody.py"),
        "capture",
        root,
        expected,
        JSON.stringify(overlayPaths),
        JSON.stringify(selected),
      ],
      { env: { PYTHONDONTWRITEBYTECODE: "1" }, timeout: 180_000 },
    );
    const { entries, ...receipt } = parseOneJSON(r.stdoutText, r.stderrText, r.status);
    assert.equal(receipt.head, expected);
    assert.equal(receipt.root, root);
    assert.equal(receipt.sparseAbsent, 0);
    assert.equal(entries.length, receipt.trackedFilesRead + receipt.unpopulatedGitlinks);
    return { ...receipt, command_id: r.id, receipt_sha256: r.stdout_sha256 };
  }
  function driverSnapshot(phase) {
    const receipt = physicalSnapshot(driverRoot, state.source.driver, phase, "driver");
    assert.equal(receipt.tree, state.driver_tree);
    state.driver_snapshots.push({ phase, ...receipt });
    persist();
    return receipt;
  }
  function sourceSnapshot(role, phase) {
    const root = roots[role],
      expected = role === "base" ? BASE : HEAD;
    const tree = role === "base" ? BASE_TREE : HEAD_TREE;
    assert.equal(git(root, ["rev-parse", "HEAD"], `${phase}-${role}-sha`), expected);
    assert.equal(git(root, ["rev-parse", "HEAD^{tree}"], `${phase}-${role}-tree`), tree);
    git(root, ["diff", "--exit-code", "HEAD"], `${phase}-${role}-tracked-clean`);
    const status = git(
      root,
      ["status", "--porcelain=v1", "--untracked-files=all"],
      `${phase}-${role}-untracked`,
    );
    const allowed = overlay ? new Set(OVERLAYS.map((f) => `?? ${f}`)) : new Set();
    for (const line of status.split("\n").filter(Boolean))
      assert(allowed.has(line), `unexpected source mutation: ${role} ${line}`);
    const overlayPaths = overlay
      ? {
          [OVERLAYS[0]]: path.join(here, "overlay/observer.rs"),
          [OVERLAYS[1]]: path.join(here, "overlay/fixtures.rs"),
        }
      : {};
    const physical = physicalSnapshot(root, expected, phase, role, overlayPaths, sourceFiles);
    assert.equal(physical.tree, tree);
    const files = Object.fromEntries(physical.selected.map((entry) => [entry.path, entry]));
    const overlays = Object.fromEntries(
      OVERLAYS.map((file, index) => {
        const actual = overlay ? digest(path.join(root, file)) : null;
        if (overlay)
          assert.equal(
            actual,
            spec.binding.files[index === 0 ? "overlay/observer.rs" : "overlay/fixtures.rs"],
          );
        return [file, actual];
      }),
    );
    const receipt = {
      role,
      phase,
      source_sha: expected,
      source_tree: tree,
      root,
      files,
      overlays,
      status,
      physical,
    };
    state.source_snapshots.push(receipt);
    persist();
    return receipt;
  }
  function verifyExecutable(build) {
    assertPhysicalFileDigest(build.executable, build.sha256);
  }
  function execute(build, args, label) {
    verifyExecutable(build);
    const result = run(label, build.executable, args, { cwd: roots[build.role], timeout: 60_000 });
    verifyExecutable(build);
    return { result, value: parseOneJSON(result.stdoutText, result.stderrText, result.status) };
  }
  try {
    for (const key of [
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "RUSTC_WRAPPER",
      "RUSTC_WORKSPACE_WRAPPER",
      "CARGO_BUILD_TARGET",
      "CARGO_BUILD_BUILD_DIR",
    ])
      assert(!process.env[key], `unexpected compiler environment ${key}`);
    for (const key of Object.keys(process.env))
      if (key.startsWith("CARGO_PROFILE_")) assert(!process.env[key], `profile override ${key}`);
    assert.equal(git(driverRoot, ["rev-parse", "HEAD"], "driver-sha"), process.env.DRIVER_SHA);
    assert.equal(
      git(driverRoot, ["status", "--porcelain=v1", "--untracked-files=all"], "driver-clean"),
      "",
    );
    state.driver_tree = git(driverRoot, ["rev-parse", "HEAD^{tree}"], "driver-tree");
    driverSnapshot("before");
    state.driver_files = Object.fromEntries(
      [
        "controller.mjs",
        "contract.mjs",
        "contract.test.mjs",
        "freeze.json",
        "README.md",
        "commands.mjs",
        "physical-custody.py",
        "custody.test.mjs",
        "REUSED_HELPERS.md",
        ...Object.keys(spec.binding.files),
      ].map((file) => [file, digest(path.join(here, file))]),
    );
    const retainedInputs = path.join(out, "driver-inputs");
    fs.mkdirSync(retainedInputs);
    for (const [file, expected] of Object.entries(state.driver_files)) {
      const retained = path.join(retainedInputs, file);
      fs.mkdirSync(path.dirname(retained), { recursive: true });
      fs.copyFileSync(path.join(here, file), retained);
      assert.equal(digest(retained), expected, file);
    }
    const workflow = ".github/workflows/shipped-profile-measure.yml";
    state.workflow_sha256 = digest(path.join(driverRoot, workflow));
    fs.copyFileSync(path.join(driverRoot, workflow), path.join(retainedInputs, "workflow.yml"));
    assert.equal(digest(path.join(retainedInputs, "workflow.yml")), state.workflow_sha256);
    for (const role of ["base", "head"]) before[role] = sourceSnapshot(role, "before-overlay");
    for (const file of ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"])
      assert.deepEqual(before.base.files[file], before.head.files[file], file);
    fs.mkdirSync(path.join(out, "binaries"));
    fs.mkdirSync(path.join(out, "controls"));
    fs.mkdirSync(path.join(out, "captures"));
    fs.mkdirSync(path.join(out, "codegen"));
    project = path.join(out, "project");
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, "vite.config.mjs"), CONFIG);
    state.project = project;
    run("host-uname", "uname", ["-a"]);
    run("host-cpu", "lscpu", []);
    run("host-packages", "dpkg-query", ["-W", "gcc", "g++", "binutils", "libc6", "cmake"]);
    run("node-version", process.execPath, ["--version"]);
    cargo = run("pinned-cargo-path", "rustup", [
      "which",
      "--toolchain",
      "1.100.0",
      "cargo",
    ]).stdoutText.trim();
    rustc = run("pinned-rustc-path", "rustup", [
      "which",
      "--toolchain",
      "1.100.0",
      "rustc",
    ]).stdoutText.trim();
    const cargoVersion = run("cargo-version", cargo, ["--version", "--verbose"]).stdoutText;
    const rustcVersion = run("rustc-version", rustc, ["--version", "--verbose"]).stdoutText;
    assert.match(cargoVersion, /^cargo 1\.100\.0 /mu);
    assert.match(rustcVersion, /^rustc 1\.100\.0 /mu);
    const targetParent = path.join(
      process.env.RUNNER_TEMP,
      `root-match-cargo-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
    );
    assert(!fs.existsSync(targetParent));
    fs.mkdirSync(targetParent);
    const controlTarget = path.join(targetParent, "source-controls");
    fs.mkdirSync(controlTarget);
    const controlEnv = {
      CARGO_TARGET_DIR: controlTarget,
      CARGO_INCREMENTAL: "0",
      CARGO_TERM_COLOR: "never",
      RUSTC: rustc,
    };
    const controls = [
      {
        id: "l1-seven-original-header-controls",
        args: ["-p", "vize_l1", "--test", "open_tag_directive_values"],
        count: 7,
        name: "first_predicate_match_short_circuits_while_later_freezing_still_refuses",
        target: "open_tag_directive_values",
      },
      {
        id: "maestro-original-offset-contract",
        args: [
          "-p",
          "vize_maestro",
          "--lib",
          "root_pattern_requests_share_subject_classification_and_completion_insertion_points",
        ],
        count: 1,
        name: "ide::context::tests::root_pattern_requests_share_subject_classification_and_completion_insertion_points",
        target: "vize_maestro",
      },
      {
        id: "maestro-all-original-public-packets",
        args: ["-p", "vize_maestro", "--test", "root_match_context_packets"],
        count: 1,
        name: "every_authored_byte_preserves_original_root_match_context_packets",
        target: "root_match_context_packets",
      },
    ];
    for (const control of controls) {
      driverSnapshot(`before-${control.id}`);
      sourceSnapshot("head", `before-${control.id}`);
      const r = run(
        control.id,
        cargo,
        [
          "test",
          "--locked",
          "--profile",
          "ci",
          "--message-format=json-render-diagnostics",
          ...control.args,
        ],
        { cwd: roots.head, env: controlEnv, timeout: 60 * 60_000 },
      );
      assertRustControl(r.stdoutText, control.count, control.name);
      const artifacts = cargoRows(r.stdoutText).filter(
        (row) =>
          row.reason === "compiler-artifact" &&
          row.target?.name === control.target &&
          row.profile?.test &&
          row.executable,
      );
      assert.equal(artifacts.length, 1);
      const artifact = artifacts[0];
      assert.equal(artifact.fresh, false);
      assert(artifact.executable.startsWith(`${controlTarget}/ci/`));
      const retained = path.join(out, "controls", `${control.id}.elf`);
      fs.copyFileSync(artifact.executable, retained);
      const item = {
        ...control,
        command_id: r.id,
        artifact,
        executable_sha256: digest(retained),
        retained,
      };
      state.source_controls.push(item);
      json(path.join(out, "controls", `${control.id}.json`), item);
      persist();
    }
    assert.equal(state.source_controls.length, 3);
    // Measurement builds are independent of the source-control target and one another.
    for (const role of ["base", "head"]) {
      const main = path.join(roots[role], OVERLAYS[0]),
        fixtures = path.join(roots[role], OVERLAYS[1]);
      assert(!fs.existsSync(main) && !fs.existsSync(fixtures));
      fs.mkdirSync(path.dirname(fixtures), { recursive: true });
      fs.copyFileSync(path.join(here, "overlay/observer.rs"), main);
      fs.copyFileSync(path.join(here, "overlay/fixtures.rs"), fixtures);
    }
    overlay = true;
    for (const role of ["base", "head"]) sourceSnapshot(role, "before-build");
    for (const id of VARIANTS) {
      const [role, flavor] = id.split("-"),
        target = path.join(targetParent, id);
      driverSnapshot(`before-build-${id}`);
      sourceSnapshot(role, `before-build-${id}`);
      assert(!fs.existsSync(target));
      fs.mkdirSync(target);
      assert.equal(fs.readdirSync(target).length, 0);
      const args = [
        "rustc",
        "--locked",
        "--profile",
        "ci-opt",
        "--target",
        TRIPLE,
        "-p",
        "vize_maestro",
        "--example",
        EXAMPLE,
        "--message-format=json-render-diagnostics",
        "-vv",
        "--",
        "--check-cfg",
        "cfg(root_match_context_instrumented)",
      ];
      if (flavor === "instrumented") args.push("--cfg", "root_match_context_instrumented");
      const r = run(`build-${id}`, cargo, args, {
        cwd: roots[role],
        env: { ...controlEnv, CARGO_TARGET_DIR: target },
        timeout: 90 * 60_000,
      });
      const rows = cargoRows(r.stdoutText);
      const artifacts = rows.filter(
        (row) =>
          row.reason === "compiler-artifact" && row.target?.name === EXAMPLE && row.executable,
      );
      assert.equal(artifacts.length, 1);
      const commands = r.stderrText
        .split("\n")
        .filter((line) => line.includes("Running `") && line.includes(`--crate-name ${EXAMPLE} `));
      assert.equal(commands.length, 1, "retain one real final example rustc command");
      const binding = {
        id,
        role,
        flavor,
        source_sha: role === "base" ? BASE : HEAD,
        source_tree: role === "base" ? BASE_TREE : HEAD_TREE,
        source_root: roots[role],
        target_root: target,
        executable: artifacts[0].executable,
        rustc_path: rustc,
      };
      const build = validateBuild(
        spec,
        binding,
        rows,
        commands[0],
        fs.readFileSync(binding.executable),
      );
      variants.push(build);
      state.builds.push({ ...build, command_id: r.id, target_started_empty: true });
      persist();
      fs.copyFileSync(build.executable, path.join(out, "binaries", `${id}.elf`));
      assert.equal(digest(path.join(out, "binaries", `${id}.elf`)), build.sha256);
      json(path.join(out, "binaries", `${id}.json`), state.builds.at(-1));
      sourceSnapshot(role, `after-${id}-build`);
      run(`elf-header-${id}`, "readelf", ["-h", "-l", "-S", "-n", build.executable]);
      run(`elf-cfi-${id}`, "readelf", ["-wf", build.executable]);
      const symbols = run(`symbols-${id}`, "nm", [
        "-S",
        "--defined-only",
        "--demangle",
        build.executable,
      ]);
      fs.copyFileSync(
        path.join(out, symbols.stdout),
        path.join(out, "codegen", `${id}.symbols.txt`),
      );
      if (flavor === "normal") {
        // The retained original ELF is authoritative even if a requested helper was inlined.
        const wanted = symbols.stdoutText
          .split("\n")
          .filter((line) =>
            /IdeContext::|root_match_subject_at|directive_values|root_match_context_observer::(?:main|measure)/u.test(
              line,
            ),
          );
        assert(wanted.some((line) => /root_match_context_observer::(?:main|measure)/u.test(line)));
        json(path.join(out, "codegen", `${id}.selected-symbols.json`), wanted);
        const seen = new Set();
        for (const line of wanted) {
          const match = /^([a-f0-9]+)\s+([a-f0-9]+)\s+[tTwW]\s/u.exec(line);
          if (!match) continue;
          const start = BigInt(`0x${match[1]}`),
            size = BigInt(`0x${match[2]}`);
          if (!size || seen.has(String(start))) continue;
          seen.add(String(start));
          run(`disassemble-${id}-${match[1]}`, "objdump", [
            "--disassemble",
            "--demangle",
            `--start-address=0x${start.toString(16)}`,
            `--stop-address=0x${(start + size).toString(16)}`,
            build.executable,
          ]);
        }
      }
    }
    validateBuildSet(variants);
    for (const build of variants) {
      const { result, value } = execute(build, ["capture", project], `capture-${build.id}`);
      validateCapture(value, spec, project);
      state.captures.push({
        variant_id: build.id,
        source_sha: build.source_sha,
        command_id: result.id,
        packet_sha256: result.stdout_sha256,
      });
      fs.copyFileSync(
        path.join(out, result.stdout),
        path.join(out, "captures", `${build.id}.json`),
      );
      persist();
    }
    assert.equal(state.captures.length, 4);
    driverSnapshot("before-first-measurement");
    for (const role of ["base", "head"]) sourceSnapshot(role, "before-first-measurement");
    state.measurement_started_at = new Date().toISOString();
    persist();
    for (const flavor of ["normal", "instrumented"]) {
      const rows = [],
        repetitions = flavor === "normal" ? PAIRS : 1;
      for (const [conditionIndex, condition] of spec.conditions.entries())
        for (let pair = 0; pair < repetitions; pair++) {
          const first = pair % 2 ? "head" : "base",
            row = { condition_index: conditionIndex, pair, first };
          for (const role of [first, first === "base" ? "head" : "base"]) {
            const build = variants.find((b) => b.id === `${role}-${flavor}`);
            const { result, value } = execute(
              build,
              [
                "measure",
                project,
                condition.case,
                condition.enabled ? "enabled" : "disabled",
                path.join(here, "witness.json"),
              ],
              `${flavor}-${conditionIndex}-${pair}-${role}`,
            );
            validateObservation(value, build, condition, project);
            row[role] = {
              variant_id: build.id,
              source_sha: build.source_sha,
              executable_sha256: build.sha256,
              command_id: result.id,
              observation: value,
            };
            state.measured_processes++;
            persist();
          }
          rows.push(row);
          fs.appendFileSync(path.join(out, `${flavor}.jsonl`), JSON.stringify(row) + "\n");
        }
      validateSchedule(rows, spec, variants, project, flavor);
      json(path.join(out, `${flavor}.json`), rows);
    }
    assert.equal(state.measured_processes, 6912);
    const normal = JSON.parse(fs.readFileSync(path.join(out, "normal.json"))),
      counting = JSON.parse(fs.readFileSync(path.join(out, "instrumented.json")));
    validateCompleteDataset(normal, counting, spec, variants, project);
    const summary = [];
    for (const [index, condition] of spec.conditions.entries())
      for (const phase of ["cold", "warm"]) {
        const rows = normal.filter((r) => r.condition_index === index),
          counts = counting[index];
        const ratios = rows.map(
          (r) => r.head.observation[`${phase}_ns`] / r.base.observation[`${phase}_ns`],
        );
        summary.push({
          case: condition.case,
          enabled: condition.enabled,
          phase,
          pairs: PAIRS,
          paired_ratio_median: median(ratios),
          paired_ratio_min: Math.min(...ratios),
          paired_ratio_max: Math.max(...ratios),
          head_slower_pairs: ratios.filter((r) => r > 1).length,
          base_ns_median: median(rows.map((r) => r.base.observation[`${phase}_ns`])),
          head_ns_median: median(rows.map((r) => r.head.observation[`${phase}_ns`])),
          base_allocations: counts.base.observation[`${phase}_allocations`],
          head_allocations: counts.head.observation[`${phase}_allocations`],
        });
      }
    for (const role of ["base", "head"])
      assert(
        counting.some((r) => r[role].observation.cold_allocations.calls > 0),
        "real positive installed-counter witness required",
      );
    json(path.join(out, "summary.json"), summary);
    state.counter_increases = summary.filter(
      (r) =>
        r.head_allocations.calls > r.base_allocations.calls ||
        r.head_allocations.peak_bytes_over_start > r.base_allocations.peak_bytes_over_start,
    );
    state.protocol_complete = true;
    persist();
  } catch (error) {
    state.failures.push({ phase: "campaign", error: error.stack ?? String(error) });
    persist();
  } finally {
    inFinally = true;
    let custodyComplete = true;
    const custody = (item, check) => {
      try {
        check();
      } catch (error) {
        custodyComplete = false;
        state.failures.push({
          phase: "finally-custody",
          item,
          error: error.stack ?? String(error),
        });
      }
      persist();
    };
    custody("driver", () => {
      assert.equal(
        git(driverRoot, ["rev-parse", "HEAD"], "finally-driver-sha"),
        state.source.driver,
      );
      assert.equal(
        git(
          driverRoot,
          ["status", "--porcelain=v1", "--untracked-files=all"],
          "finally-driver-clean",
        ),
        "",
      );
      driverSnapshot("finally");
    });
    custody("driver-inputs", () => {
      for (const [file, expected] of Object.entries(state.driver_files ?? {})) {
        assert.equal(digest(path.join(here, file)), expected, file);
        assert.equal(digest(path.join(out, "driver-inputs", file)), expected, `retained ${file}`);
      }
      if (state.workflow_sha256) {
        assert.equal(
          digest(path.join(driverRoot, ".github/workflows/shipped-profile-measure.yml")),
          state.workflow_sha256,
        );
        assert.equal(digest(path.join(out, "driver-inputs/workflow.yml")), state.workflow_sha256);
      }
    });
    for (const role of ["base", "head"])
      custody(`source-${role}`, () => {
        after[role] = sourceSnapshot(role, "finally");
        if (before[role]) assert.deepEqual(after[role].files, before[role].files);
      });
    for (const build of variants) {
      custody(`executable-${build.id}`, () => verifyExecutable(build));
      custody(`retained-executable-${build.id}`, () => {
        assertPhysicalFileDigest(path.join(out, "binaries", `${build.id}.elf`), build.sha256);
      });
    }
    for (const control of state.source_controls) {
      custody(`control-executable-${control.id}`, () => {
        assertPhysicalFileDigest(control.artifact.executable, control.executable_sha256);
      });
      custody(`retained-control-executable-${control.id}`, () => {
        assertPhysicalFileDigest(control.retained, control.executable_sha256);
      });
    }
    if (project)
      custody("project-configuration", () => {
        assert.equal(fs.readFileSync(path.join(project, "vite.config.mjs"), "utf8"), CONFIG);
      });
    state.final_custody = custodyComplete;
    state.protocol_complete &&= state.final_custody && state.failures.length === 0;
    state.commands = commands.length;
    state.finished_at = new Date().toISOString();
    persist();
    fs.writeFileSync(
      path.join(out, "summary.txt"),
      `Protocol complete: ${state.protocol_complete}\nAcceptance: not assessed\nNormal processes expected: 6696; all measured processes: ${state.measured_processes}\nScope: request construction; no full LSP wire, didOpen, private-context, shipping allocator, full-product or completion claim.\n`,
    );
  }
  if (!state.protocol_complete)
    throw new Error("root-match capture incomplete; all partial evidence retained");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error) => {
    process.stderr.write(String(error.stack ?? error) + "\n");
    process.exitCode = 1;
  });
}
