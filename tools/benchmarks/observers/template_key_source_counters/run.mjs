import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  counterArgs,
  runtimeEnv,
  validateAnnotateVersion,
} from "../template_key_counters/contract.mjs";
import { requireTest, observations } from "../../scripts/template-key-owned-profile-contract.mjs";
import { PIN, ELF, INPUT, ARMS, ARGV, HASH, requireEvent } from "./state.mjs";
import { sources, assertOverlay, receipt, bytesAt } from "./custody.mjs";
import { runBuild, assertBuildRuntime, assertProducedImages } from "./build.mjs";
import { validateCapture } from "./capture-contract.mjs";
import { validateGraphSet } from "./graphs.mjs";
import { recordedCommand } from "./commands.mjs";

const mode = process.argv[2];
assert(["prepare", "build", "collect"].includes(mode));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  paths = Object.fromEntries(
    ["driver", "head", "base"].map((role) => [role, path.join(workspace, role)]),
  );
const out = path.join(workspace, "template-key-source-counter"),
  manifestPath = path.join(out, "manifest.json");
const target = path.join(
  realpathSync(process.env.RUNNER_TEMP),
  `template-key-source-counter-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
);
let manifest;
if (mode === "prepare") {
  assert(!existsSync(out) && !existsSync(target));
  mkdirSync(out);
  manifest = {
    schema: 1,
    pin: PIN,
    driver_sha: process.env.DRIVER_SHA,
    phase: "preparing",
    qualified: false,
    protocol_complete: false,
    started_at: new Date().toISOString(),
    commands: [],
    attempts: [],
    errors: [],
    plan: {
      fresh_normal_builds: 1,
      capture_tests: 1,
      fixture_pairs: 12,
      complete_packets: 24,
      counter_processes: 2,
      full_calls_per_counter_arm: 16,
      latency_samples: 0,
      allocation_windows: 0,
      RSS_samples: 0,
      scope:
        "Auxiliary whole-process Ir, including startup/libtest/I/O/registry/16 full calls/destruction; no routine-window or latency acceptance",
    },
  };
} else {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.deepEqual(manifest.pin, PIN);
  assert.equal(manifest.driver_sha, process.env.DRIVER_SHA);
  assert.equal(
    manifest.phase,
    mode === "build" ? "prepared" : "normal-built-and-all-packets-validated",
  );
}
const save = () => writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
save();
const failure = (error) => ({ name: error.name, message: error.message, stack: error.stack });
function command(
  label,
  executable,
  args,
  {
    cwd = paths.head,
    env = process.env,
    timeout = 120000,
    required = true,
    readOutput = true,
  } = {},
) {
  const raw = recordedCommand(out, label, executable, args, { cwd, env, timeout, readOutput });
  manifest.commands.push(raw.row);
  save();
  if (required) {
    assert.equal(raw.row.error, null);
    assert.equal(raw.row.signal, null);
    assert.equal(raw.row.status, 0, `${label} failed; retained logs are authoritative`);
  }
  return { ...raw.row, stdout: raw.stdout, stderr: raw.stderr };
}
function physicalExecutable(file) {
  const resolved = realpathSync(file);
  assert(lstatSync(resolved).isFile());
  return { ...receipt(resolved), file, resolved };
}
function guardSource() {
  if (manifest.overlay) assertOverlay(paths, manifest.sources_before, manifest.overlay);
  else assert.deepEqual(sources(paths, manifest.driver_sha), manifest.sources_before);
}
function captureRaw() {
  const row = manifest.commands.find((row) => row.label === "capture-all-positive-packets");
  assert(row);
  return {
    ...row,
    stdout: readFileSync(path.join(out, row.stdout), "utf8"),
    stderr: readFileSync(path.join(out, row.stderr), "utf8"),
  };
}
function guardRuntime() {
  assertBuildRuntime(manifest, out);
  assert.deepEqual(validateCapture(captureRaw(), path.join(out, "normal")), manifest.capture);
}
function rawGraphs(arm) {
  const directory = path.join(out, arm),
    names = readdirSync(directory).sort();
  assert(
    names.every((name) => /^(?:callgrind\.out\.|valgrind\.log\.)/u.test(name)),
    "unknown arm output",
  );
  const files = names.map((name) => {
    const bytes = bytesAt(directory, name);
    return { name, bytes };
  });
  return {
    graphs: files.filter((row) => row.name.startsWith("callgrind.out.")),
    logs: files.filter((row) => row.name.startsWith("valgrind.log.")),
  };
}
function graphReceipts(data) {
  return [...data.graphs, ...data.logs].map(({ name, bytes }) => ({
    name,
    bytes: bytes.length,
    sha256: HASH(bytes),
  }));
}
function validateNative(raw, arm) {
  assert.equal(raw.status, 0);
  assert.equal(raw.signal, null);
  assert.equal(raw.error, null);
  assert(Number.isSafeInteger(raw.child_pid) && raw.child_pid > 0);
  requireTest(raw.stdout, "individual_positive_memory");
  const input = manifest.capture.find((row) => row.label === "single-template-2048");
  assert(input);
  assert.deepEqual(observations(raw.stderr), [
    {
      kind: "memory",
      scope: "single",
      arm,
      lane: "template",
      rows: 2048,
      iterations: 16,
      source_bytes: input.source_bytes,
    },
  ]);
}
let completed = false;
try {
  requireEvent(process.env);
  assert.equal(
    realpathSync(path.dirname(fileURLToPath(import.meta.url))),
    path.join(paths.driver, "tools/benchmarks/observers/template_key_source_counters"),
  );
  if (mode === "prepare") {
    manifest.sources_before = sources(paths, manifest.driver_sha);
    save();
    command("libc-before-install", "getconf", ["GNU_LIBC_VERSION"]);
    command("libc-packages-before-install", "dpkg-query", ["-W", "libc6", "libc-bin"]);
    manifest.libc_before_install = [
      "/lib/x86_64-linux-gnu/libc.so.6",
      "/lib64/ld-linux-x86-64.so.2",
    ].map(physicalExecutable);
    manifest.phase = "prepared";
  } else if (mode === "build") {
    guardSource();
    manifest.phase = "building-normal";
    save();
    assert.match(command("rustc-version", "rustc", ["-vV"]).stdout, /^release: 1\.100\.0$/mu);
    assert.match(command("cargo-version", "cargo", ["-vV"]).stdout, /^release: 1\.100\.0$/mu);
    manifest.build_environment = Object.fromEntries(
      Object.entries(process.env).filter(([name]) =>
        /^(PATH|RUSTUP_TOOLCHAIN|RUSTUP_HOME|CARGO_HOME|RAYON_NUM_THREADS|CARGO_.*|RUSTC.*|RUSTFLAGS|RUNNER_(OS|ARCH)|GITHUB_(RUN_ID|RUN_ATTEMPT|WORKFLOW_SHA))$/u.test(
          name,
        ),
      ),
    );
    save();
    runBuild({ paths, manifest, save, command, out, target });
  } else {
    guardSource();
    guardRuntime();
    manifest.phase = "collecting";
    save();
    command("node-version", process.execPath, ["--version"]);
    command("cpu", "lscpu", []);
    command("kernel", "uname", ["-a"]);
    command("libc-version", "getconf", ["GNU_LIBC_VERSION"]);
    command("libc-packages", "dpkg-query", ["-W", "libc6", "libc-bin", "valgrind", "binutils"]);
    const version = command("valgrind-version", "/usr/bin/valgrind", ["--version"]).stdout;
    command("valgrind-help", "/usr/bin/valgrind", ["--tool=callgrind", "--help"]);
    command("readelf-version", "/usr/bin/readelf", ["--version"]);
    command("objdump-version", "/usr/bin/objdump", ["--version"]);
    manifest.annotate_metadata = validateAnnotateVersion(
      command("annotate-version", "/usr/bin/callgrind_annotate", ["--version"], {
        required: false,
      }),
      version,
    );
    const toolFiles = [
      "/usr/bin/valgrind",
      "/usr/bin/valgrind.bin",
      "/usr/libexec/valgrind/callgrind-amd64-linux",
      "/usr/libexec/valgrind/vgpreload_core-amd64-linux.so",
      "/usr/bin/callgrind_annotate",
      "/usr/bin/readelf",
      "/usr/bin/objdump",
      "/usr/bin/nm",
      "/lib/x86_64-linux-gnu/libc.so.6",
      "/lib64/ld-linux-x86-64.so.2",
    ];
    manifest.tools_before = toolFiles.map(physicalExecutable);
    save();
    const elf = path.join(out, ELF),
      input = path.join(out, INPUT);
    for (const name of readdirSync(path.join(out, "normal")))
      chmodSync(path.join(out, "normal", name), 0o444);
    const headers = command("elf-headers", "/usr/bin/readelf", [
      "-hW",
      "-lW",
      "-dW",
      "-VW",
      "-nW",
      elf,
    ]).stdout;
    const ids = [...headers.matchAll(/Build ID: ([a-f0-9]+)/gu)];
    assert.equal(ids.length, 1);
    manifest.build.build_id = ids[0][1];
    command("elf-symbols", "/usr/bin/readelf", ["-sW", elf], { readOutput: false });
    command("elf-nm", "/usr/bin/nm", ["-n", "-S", elf], { readOutput: false });
    command("elf-nm-demangled", "/usr/bin/nm", ["-n", "-S", "-C", elf], { readOutput: false });
    command("elf-unwind", "/usr/bin/readelf", ["--debug-dump=frames", elf], { readOutput: false });
    command("elf-actual-disassembly", "/usr/bin/objdump", ["-d", "-C", elf], {
      timeout: 300000,
      readOutput: false,
    });
    save();
    for (const arm of ARMS) {
      guardSource();
      guardRuntime();
      assert.deepEqual(toolFiles.map(physicalExecutable), manifest.tools_before);
      const directory = path.join(out, arm);
      mkdirSync(directory);
      const env = runtimeEnv(process.env, arm, input),
        attempt = {
          arm,
          invocations: 1,
          expected_calls: 16,
          positive_per_call: 16384,
          environment: env,
          parent_pid: process.pid,
          status: "starting",
        };
      manifest.attempts.push(attempt);
      save();
      try {
        const raw = command(`counter-${arm}`, "/usr/bin/valgrind", counterArgs(elf, directory), {
          env,
          required: false,
          timeout: PIN.arm_timeout_ms,
        });
        attempt.exit = {
          status: raw.status,
          signal: raw.signal,
          error: raw.error,
          child_pid: raw.child_pid,
        };
        validateNative(raw, arm);
        attempt.completed_calls = 16;
        attempt.native_test_passed = true;
      } catch (error) {
        attempt.error = failure(error);
        attempt.native_test_passed = false;
      } finally {
        attempt.outputs = graphReceipts(rawGraphs(arm));
        attempt.status = "retained";
        save();
      }
    }
    assert.deepEqual(
      manifest.attempts.map((row) => row.arm),
      ARMS,
    );
    for (const attempt of manifest.attempts) {
      assert.equal(attempt.invocations, 1);
      assert(attempt.native_test_passed, "failed native arm supplies no complete-call credit");
      const data = rawGraphs(attempt.arm),
        expected = {
          pid: attempt.exit.child_pid,
          parent_pid: process.pid,
          command: [elf, ...ARGV].join(" "),
          arm: attempt.arm,
        };
      attempt.counter = validateGraphSet(data.graphs, data.logs, expected);
      for (const [index, row] of attempt.counter.threads.entries())
        for (const [kind, args] of [
          ["self", ["--inclusive=no", "--tree=none"]],
          ["inclusive", ["--inclusive=yes", "--tree=both"]],
        ])
          command(
            `annotate-${attempt.arm}-${index}-${kind}`,
            "/usr/bin/callgrind_annotate",
            [
              "--show=Ir",
              "--threshold=100",
              "--auto=no",
              ...args,
              path.join(out, attempt.arm, row.file),
            ],
            { timeout: 300000, readOutput: false },
          );
      assert.deepEqual(graphReceipts(rawGraphs(attempt.arm)), attempt.outputs);
      save();
    }
    manifest.complete_native_calls = 32;
    completed = true;
  }
} catch (error) {
  manifest.errors.push(failure(error));
  manifest.phase = "failed";
  process.exitCode = 1;
} finally {
  const guards = [
    [
      "all-produced-images-before-metadata-refusal",
      () => {
        if (manifest.produced_cargo_images) assertProducedImages(manifest.produced_cargo_images);
      },
    ],
    [
      "source",
      () => {
        if (manifest.sources_before) guardSource();
      },
    ],
    [
      "actual-original-and-retained-ELF",
      () => {
        if (manifest.build?.retained_before) assertBuildRuntime(manifest, out);
      },
    ],
    [
      "complete-fixtures-and-packets",
      () => {
        if (manifest.capture) guardRuntime();
      },
    ],
    [
      "tools",
      () => {
        if (manifest.tools_before)
          assert.deepEqual(
            manifest.tools_before.map((row) => physicalExecutable(row.file)),
            manifest.tools_before,
          );
      },
    ],
    [
      "all-command-streams",
      () => {
        for (const row of [...manifest.commands, ...(manifest.bootstrap_commands ?? [])])
          for (const kind of ["stdout", "stderr"]) {
            const actual = receipt(path.join(out, row[kind]));
            assert.equal(actual.bytes, row[`${kind}_bytes`]);
            assert.equal(actual.sha256, row[`${kind}_sha256`]);
          }
      },
    ],
    [
      "all-graph-and-log-streams",
      () => {
        for (const attempt of manifest.attempts)
          if (attempt.outputs)
            assert.deepEqual(graphReceipts(rawGraphs(attempt.arm)), attempt.outputs);
      },
    ],
  ];
  manifest.final_guards ??= [];
  for (const [name, guard] of guards) {
    try {
      guard();
      manifest.final_guards.push({ phase: mode, name, passed: true });
    } catch (error) {
      manifest.errors.push({ phase: mode, guard: name, ...failure(error) });
      manifest.phase = "failed";
      process.exitCode = 1;
    }
  }
  if (completed && manifest.errors.length === 0) {
    manifest.phase = "complete-counter-diagnostic";
    manifest.protocol_complete = true;
    const original = BigInt(manifest.attempts[0].counter.whole_process_Ir),
      selected = BigInt(manifest.attempts[1].counter.whole_process_Ir);
    manifest.report = {
      original_whole_process_Ir: original.toString(),
      selected_whole_process_Ir: selected.toString(),
      delta_Ir: (selected - original).toString(),
      qualified: false,
      no_latency_or_acceptance_claim: true,
    };
  }
  manifest.qualified = false;
  manifest.updated_at = new Date().toISOString();
  save();
}
