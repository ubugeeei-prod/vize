#!/usr/bin/env node
import { measurementToolchain } from "./measurement-toolchain.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reportOverBudgetHotspots } from "./instruction-hotspots.ts";
import {
  verifyRepositoryInstructionBudgets,
  verifyRepositoryInstructionSource,
} from "./instruction-methodology-transition.mjs";
import {
  levelInstructionSuites,
  formatterInstructionSuites,
  instructionSuiteSource,
} from "./instruction-counts-suites.mjs";
import {
  baselineToml,
  checkMeasurement,
  fixtureDigest,
  loadBudgets,
  loadRegistry,
  parseCallgrind,
  parseIdentities,
  ratchetBudgets,
  reconcile,
  validateMeasurement,
  validateAllocatorSetup,
  ALLOCATOR_PROTOCOL,
  LIBC_DISPATCH,
  GUEST_ENVIRONMENT,
  BUILD_SOURCE_DATE_EPOCH,
} from "./instruction-counts-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const suites = levelInstructionSuites(root);

function command(executable, args, options = {}) {
  const child = spawnSync(executable, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 128 * 1024 * 1024,
    env: process.env,
    ...options,
  });
  if (child.status !== 0) {
    throw new Error(
      `${executable} failed (${child.status ?? child.error}):\n${child.stderr ?? ""}`,
    );
  }
  return child.stdout.trim();
}

// Callgrind counts only its own guest's instructions, so independent guests
// can share the runner without changing any count.
function callgrind(executable, prefix) {
  return new Promise((resolve) => {
    const child = spawn(
      "valgrind",
      [
        "--tool=callgrind",
        "--instr-atstart=no",
        "--cache-sim=no",
        "--branch-sim=no",
        `--callgrind-out-file=${prefix}`,
        "--error-exitcode=97",
        executable,
      ],
      { cwd: root, env: GUEST_ENVIRONMENT },
    );
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => resolve({ status: null, stdout: "", stderr: String(error) }));
    child.on("close", (status) =>
      resolve({
        status,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      }),
    );
  });
}

async function mapConcurrent(items, limit, task) {
  const results = Array.from({ length: items.length });
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function flag(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  assert.ok(args[index + 1] && !args[index + 1].startsWith("--"), `${name} requires a value`);
  return path.resolve(args[index + 1]);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function collect(out, registry, formatter, sfc) {
  const selectedSuites = sfc
    ? [["vize_atelier_sfc", "sfc_parse_instructions"]]
    : formatter
      ? formatterInstructionSuites()
      : suites;
  assert.equal(process.platform, "linux", "instruction collection requires Linux");
  assert.equal(process.arch, "x64", "instruction collection requires x86_64");
  assert.equal(process.env.GITHUB_ACTIONS, "true", "baseline collection requires GitHub Actions");
  assert.ok(!fs.existsSync(out), `refusing to reuse measurement output directory ${out}`);
  fs.mkdirSync(out, { recursive: true });
  const toolchain = measurementToolchain(root);
  assert.ok(
    /^\d+\.\d+\.\d+$/.test(toolchain),
    "repository Rust toolchain must be an exact version",
  );
  const rustc = command("rustc", [`+${toolchain}`, "--version"]);
  assert.ok(
    rustc.startsWith(`rustc ${toolchain} `),
    "measurement must use the repository's pinned Rust",
  );
  verifyRepositoryInstructionBudgets({ methodology: { rustc } }, root);
  const valgrind = command("valgrind", ["--version"]);
  assert.equal(valgrind, "valgrind-3.22.0", "use the pinned Ubuntu 24.04 Valgrind version");
  const report = {
    schema_version: 1,
    source_commit: command("git", ["rev-parse", "HEAD"]),
    recorded_run: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
    methodology: {
      allocator: ALLOCATOR_PROTOCOL,
      flags: "target-cpu=x86-64;instr-atstart=no;cache-sim=no;branch-sim=no",
      fixture_digest: "input-identity-v2",
      guest_context: "fixed-env-fixed-argv0-v1",
      libc: command("getconf", ["GNU_LIBC_VERSION"]),
      libc_dispatch: LIBC_DISPATCH,
      profile: "ci-opt",
      rustc,
      target: "x86_64-unknown-linux-gnu",
      valgrind,
      window_protocol: "callgrind-client-call-boundary-v1",
    },
    runs: [],
  };
  // A caller comparing a source pair may pin its own shared clock.
  const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH ?? BUILD_SOURCE_DATE_EPOCH;
  assert.match(sourceDateEpoch, /^\d+$/, "SOURCE_DATE_EPOCH must be a Unix timestamp");
  writeJson(path.join(out, "environment.json"), {
    run_attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    workflow: process.env.GITHUB_WORKFLOW,
    job: process.env.GITHUB_JOB,
    guest_environment: GUEST_ENVIRONMENT,
    source_date_epoch: sourceDateEpoch,
    uname: command("uname", ["-a"]),
    cpu: fs.readFileSync("/proc/cpuinfo", "utf8"),
    dpkg: command("dpkg-query", ["-W", "valgrind", "libc6"]),
  });
  // One optimized Cargo build, then three fresh executions of every suite.
  // Never run Cargo or Criterion sampling inside Valgrind.
  const cargoArgs = [
    `+${toolchain}`,
    "bench",
    "--locked",
    "--no-run",
    "--profile",
    "ci-opt",
    "--features",
    "davinci_harness/instruction-counts",
    "--message-format=json",
  ];
  for (const pkg of new Set(selectedSuites.map(([pkg]) => pkg))) cargoArgs.push("-p", pkg);
  for (const bench of new Set(selectedSuites.map(([, bench]) => bench)))
    cargoArgs.push("--bench", bench);
  const buildEnv = {
    ...process.env,
    RUSTFLAGS: "-C target-cpu=x86-64",
    SOURCE_DATE_EPOCH: sourceDateEpoch,
  };
  const freshBuild = process.env.VIZE_INSTRUCTION_REBUILD === "1";
  if (freshBuild) {
    // Bootstrap cross-job proof must not reuse the same benchmark binaries.
    // Clear only the harness package; Cargo rebuilds its benchmark dependents
    // while retaining unrelated optimized dependencies in the sticky cache.
    command("cargo", [`+${toolchain}`, "clean", "--profile", "ci-opt", "-p", "davinci_harness"]);
  }
  const build = command("cargo", cargoArgs, { env: buildEnv });
  const artifacts = build
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter(
      (row) =>
        row.reason === "compiler-artifact" && row.executable && row.target.kind.includes("bench"),
    );
  const binaries = selectedSuites.map(([pkg, bench]) => {
    const source = instructionSuiteSource(root, [pkg, bench]);
    const matches = artifacts.filter((row) => path.resolve(row.target.src_path) === source);
    assert.equal(matches.length, 1, `missing or duplicate build artifact ${pkg}/${bench}`);
    const artifact = matches[0];
    if (freshBuild)
      assert.equal(artifact.fresh, false, `${pkg}/${bench}: benchmark binary was reused`);
    return { pkg, bench, source, executable: artifact.executable, fresh: artifact.fresh };
  });
  writeJson(
    path.join(out, "binaries.json"),
    binaries.map(({ pkg, bench, executable, fresh }) => ({
      pkg,
      bench,
      fresh,
      sha256: command("sha256sum", [executable]).split(" ")[0],
    })),
  );
  // Variable CI environment lengths change guest stack addresses. libc copy
  // routines branch on address aliasing even with the same binary and bytes.
  // Keep both environment and argv0 fixed, including across target renames.
  // Links stay outside the uploaded artifact so binaries do not bloat it.
  const probeDir = path.join(
    path.dirname(out),
    formatter ? "formatter-instruction-probes" : "instruction-probes",
  );
  assert.ok(!fs.existsSync(probeDir), `refusing to reuse guest executable directory ${probeDir}`);
  fs.mkdirSync(probeDir);
  const probes = binaries.map((suite, index) => {
    const executable = path.join(probeDir, `probe-${String(index).padStart(2, "0")}`);
    fs.symlinkSync(suite.executable, executable);
    return { ...suite, executable };
  });
  // Every execution of the three runs is its own fresh guest with its own dump
  // prefix, so they run one per core and are reconciled below in run order.
  const executions = [];
  for (let run = 1; run <= 3; run += 1) {
    const runDir = path.join(out, `run-${run}`);
    fs.mkdirSync(runDir);
    for (const suite of probes) {
      const prefix = path.join(runDir, `${suite.pkg}-${suite.bench}.callgrind`);
      executions.push({ run, suite, prefix });
    }
  }
  const results = await mapConcurrent(executions, os.availableParallelism(), ({ suite, prefix }) =>
    callgrind(suite.executable, prefix),
  );
  for (let run = 1; run <= 3; run += 1) {
    const rows = {};
    const runDir = path.join(out, `run-${run}`);
    for (const [index, { run: owner, suite, prefix }] of executions.entries()) {
      if (owner !== run) continue;
      const measured = results[index];
      fs.writeFileSync(`${prefix}.stderr`, measured.stderr ?? "");
      fs.writeFileSync(`${prefix}.stdout`, measured.stdout ?? "");
      assert.equal(
        measured.status,
        0,
        `Valgrind failed ${suite.pkg}/${suite.bench}: ${measured.stderr}`,
      );
      validateAllocatorSetup(measured.stderr);
      const identities = parseIdentities(measured.stderr);
      const dumps = new Map();
      for (const file of fs
        .readdirSync(runDir)
        .filter(
          (file) =>
            file === path.basename(prefix) ||
            (file.startsWith(`${path.basename(prefix)}.`) && /\.\d+$/.test(file)),
        )) {
        const dump = parseCallgrind(fs.readFileSync(path.join(runDir, file), "utf8"));
        if (!dump) continue;
        assert.ok(!dumps.has(dump.bench_id), `duplicate dump ${dump.bench_id}`);
        dumps.set(dump.bench_id, dump.instructions);
      }
      reconcile(
        new Set(dumps.keys()),
        new Set(identities.keys()),
        `${suite.pkg}/${suite.bench} dumps`,
      );
      for (const [id, identity] of identities) {
        assert.ok(!Object.hasOwn(rows, id), `duplicate benchmark ${id}`);
        rows[id] = {
          fixture: identity.fixture,
          fixture_sha256: fixtureDigest(root, identity.fixture, suite.source),
          instructions: dumps.get(id),
          window: identity.window,
        };
      }
      console.log(
        `instruction-counts: run=${run} suite=${suite.pkg}/${suite.bench} measured=${dumps.size}`,
      );
    }
    reconcile(new Set(Object.keys(rows)), registry, `run ${run}`);
    report.runs.push(rows);
    writeJson(path.join(out, `run-${run}.json`), rows);
  }
  // Publish evidence even when deterministic equality fails, for diagnosis.
  writeJson(path.join(out, "measurement.json"), report);
  validateMeasurement(report, registry);
  fs.writeFileSync(path.join(out, "measured-budgets.toml"), baselineToml(report));
  console.log(`instruction-counts: ${registry.size} benchmarks identical across three executions`);
}

try {
  const args = process.argv.slice(2);
  const modes = args.filter((arg) =>
    ["--collect", "--check", "--baseline", "--verify-budgets"].includes(arg),
  );
  assert.equal(modes.length, 1, "select exactly one --collect/--check/--baseline/--verify-budgets");
  const allowed = new Set([
    "--collect",
    "--check",
    "--baseline",
    "--verify-budgets",
    "--out",
    "--measurement",
    "--budgets",
    "--base-budgets",
    "--registry",
    "--formatter",
    "--sfc-parsing",
  ]);
  for (let index = 0; index < args.length; index += 1) {
    assert.ok(allowed.has(args[index]), `unknown option ${args[index]}`);
    if (
      ![
        "--collect",
        "--check",
        "--baseline",
        "--verify-budgets",
        "--formatter",
        "--sfc-parsing",
      ].includes(args[index])
    )
      index += 1;
  }
  const formatter = args.includes("--formatter");
  const sfc = args.includes("--sfc-parsing");
  assert.ok(
    !sfc || (!formatter && modes[0] === "--collect"),
    "--sfc-parsing requires --collect without --formatter",
  );
  const plan = path.join(root, "docs/davinci/plan");
  const budgetFile = path.join(
    plan,
    formatter ? "formatter-instruction-budgets.toml" : "instruction-budgets.toml",
  );
  const output = path.join(
    root,
    sfc
      ? "target/sfc-instruction-counts"
      : formatter
        ? "target/formatter-instruction-counts"
        : "target/instruction-counts",
  );
  const registry = loadRegistry(
    flag(
      args,
      "--registry",
      path.join(
        plan,
        sfc
          ? "sfc-instruction-registry.toml"
          : formatter
            ? "formatter-instruction-registry.toml"
            : "budgets.toml",
      ),
    ),
  );
  if (modes[0] === "--collect") {
    await collect(flag(args, "--out", output), registry, formatter, sfc);
  } else if (modes[0] === "--verify-budgets") {
    const budgets = loadBudgets(flag(args, "--budgets", budgetFile), registry);
    verifyRepositoryInstructionBudgets(budgets, root);
    const base = flag(args, "--base-budgets");
    if (base) ratchetBudgets(budgets, loadBudgets(base));
    console.log(`instruction-counts: ${registry.size} pinned ceilings and ratchet verified`);
  } else {
    const report = validateMeasurement(
      readJson(flag(args, "--measurement", path.join(output, "measurement.json"))),
      registry,
    );
    if (modes[0] === "--baseline") {
      verifyRepositoryInstructionSource(report, root);
      fs.writeFileSync(flag(args, "--out", budgetFile), baselineToml(report));
    } else {
      const budgets = loadBudgets(flag(args, "--budgets", budgetFile), registry);
      verifyRepositoryInstructionSource(report, root);
      const base = flag(args, "--base-budgets");
      // The base can have fewer rows when a new benchmark is introduced.
      if (base) ratchetBudgets(budgets, loadBudgets(base));
      try {
        reportOverBudgetHotspots(
          flag(args, "--measurement", path.join(output, "measurement.json")),
          report,
          budgets,
        );
      } catch (diagnostic) {
        console.error(`instruction-hotspots: unavailable: ${diagnostic.message}`);
      }
      checkMeasurement(report, budgets);
      console.log(`instruction-counts: ${registry.size} ceilings hold`);
    }
  }
} catch (error) {
  console.error(`instruction-counts: ${error.message}`);
  process.exitCode = 1;
}
