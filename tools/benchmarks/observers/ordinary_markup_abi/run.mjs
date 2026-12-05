import { guardMultilib } from "./multilib.mjs";
import { guardTools } from "./tools.mjs";
import { acquire, captureAll, collect } from "./phases.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, statfsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PIN,
  LEDGER,
  OWNER,
  ROLES,
  requireEnvironment,
  environmentReceipt,
  save,
} from "./state.mjs";
import {
  git,
  receipt,
  snapshotSources,
  guardSnapshots,
  assertNoAmbientCargo,
  fileCensus,
} from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { dependencySource } from "./archive.mjs";
import { parseCargo, validateBuild } from "./build-contract.mjs";
import { CASES } from "./catalog.mjs";
import { validateCapture } from "./capture-contract.mjs";
requireEnvironment(process.env);
const phase = process.argv[2];
assert(["prepare", "build", "capture", "collect"].includes(phase));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE),
  paths = Object.fromEntries(
    ["driver", ...ROLES].map((role) => [role, realpathSync(path.join(workspace, role))]),
  );
const owner = path.join(paths.driver, OWNER);
assert.equal(realpathSync(path.dirname(fileURLToPath(import.meta.url))), owner);
const out = path.join(workspace, "ordinary-markup-abi"),
  manifestFile = path.join(out, "manifest.json");
let manifest,
  stages = { base: "clean", head: "clean" };
function checkpoint() {
  save(manifestFile, manifest);
}
function remain() {
  const value = manifest.deadline_ms - Date.now();
  assert(value > 0, "fixed overall collection deadline elapsed; no replacement");
  return value;
}
function command(
  label,
  executable,
  args,
  {
    cwd = paths.head,
    env = process.env,
    timeout = 600000,
    required = true,
    readOutput = true,
  } = {},
) {
  const result = recordedCommand(out, label, executable, args, {
    cwd,
    env,
    timeout: Math.min(timeout, remain()),
    readOutput,
  });
  manifest.commands.push(result.row);
  checkpoint();
  if (required) {
    assert.equal(result.row.error, null, label);
    assert.equal(result.row.signal, null, label);
    assert.equal(result.row.status, 0, label);
  }
  return result;
}
function sources() {
  return guardSnapshots(paths, manifest.sources_before, process.env.DRIVER_SHA, stages);
}
function sameFile(row) {
  const current = receipt(row.file);
  assert.deepEqual(current, row);
}
function imageGuard(row) {
  sameFile(row.producer);
  sameFile(row.retained);
  assert.equal(row.producer.sha256, row.retained.sha256);
  const built = validateBuild(
    row.variant,
    parseCargo(readFileSync(path.join(out, row.stdout), "utf8")),
    readFileSync(path.join(out, row.stderr), "utf8"),
    row.binding,
    readFileSync(row.retained.file),
  );
  dependencySource(
    paths[row.variant.role],
    built.smallvec,
    path.join(out, "smallvec-1.16.3.crate"),
    out,
    row.variant.role,
    false,
  );
  return built;
}
function completedStreams() {
  for (const row of [...manifest.commands, ...(manifest.bootstrap_commands ?? [])]) {
    for (const stream of ["stdout", "stderr"]) {
      const got = receipt(path.join(out, row[stream]));
      assert.equal(got.bytes, row[stream + "_bytes"]);
      assert.equal(got.sha256, row[stream + "_sha256"]);
    }
  }
}
function finalGuard() {
  assert(manifest.sources_before, "initial complete source custody missing");
  manifest.sources_final = sources();
  for (const row of manifest.builds ?? []) {
    for (const image of row.partial_images ?? []) {
      sameFile(image.producer);
      sameFile(image.retained);
    }
    if (row.validated) imageGuard(row);
  }
  for (const row of manifest.captures ?? [])
    for (const file of Object.values(row.files)) sameFile(file);
  for (const row of manifest.private_captures ?? []) sameFile(row.file);
  for (const row of manifest.graphs ?? []) {
    for (const file of row.files ?? []) sameFile(file);
    if (row.analysis) sameFile(row.analysis);
  }
  if (manifest.archive) assert.deepEqual(receipt(manifest.archive.file), manifest.archive);
  if (manifest.cost_environment)
    assert.deepEqual(environmentReceipt(process.env), manifest.cost_environment);
  if (manifest.multilib) guardMultilib(manifest.multilib);
  if (manifest.tools_before) guardTools(manifest.tools_before);
  for (const row of Object.values(manifest.compiler_files ?? {})) sameFile(row.physical);
  completedStreams();
}
function rehydrate() {
  return manifest.builds.filter((row) => row.validated).map(imageGuard);
}
function loadCaptures(builds) {
  return builds.flatMap((build) =>
    CASES.map((case_) => {
      const row = manifest.captures.find(
        (row) => row.build_id === build.id && row.case_id === case_.id,
      );
      assert(row);
      const raw = {
        row: row.command,
        stdout: readFileSync(path.join(out, row.command.stdout), "utf8"),
        stderr: readFileSync(path.join(out, row.command.stderr), "utf8"),
      };
      return validateCapture(raw, row.dir, build, case_);
    }),
  );
}
try {
  if (phase === "prepare") {
    assert(!existsSync(out));
    mkdirSync(out);
    mkdirSync(path.join(out, "elf"));
    const cargoHome = path.join(
      process.env.RUNNER_TEMP,
      `ordinary-abi-cargo-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
    );
    assert(!existsSync(cargoHome));
    mkdirSync(cargoHome);
    manifest = {
      schema: 1,
      observer: "ordinary-markup-abi",
      status: "preparing",
      qualified: false,
      timing_samples: 0,
      rss_samples: 0,
      planned_ledger: LEDGER,
      started_at: new Date().toISOString(),
      deadline_ms: Date.now() + 210 * 60000,
      paths,
      cargo_home: cargoHome,
      commands: [],
      builds: [],
      dependencies: {},
      private_captures: [],
      captures: [],
      counts: [],
      graphs: [],
      sources_before: null,
    };
    checkpoint();
    const fs = statfsSync(workspace);
    manifest.initial_disk_bytes = Number(fs.bavail) * Number(fs.bsize);
    checkpoint();
    assert(
      manifest.initial_disk_bytes >= 96 * 1024 ** 3,
      "96GiB initial workspace capacity required; no deletion fallback",
    );
    manifest.sources_before = snapshotSources(paths, process.env.DRIVER_SHA);
    checkpoint();
    assert.equal(git(paths.head, ["merge-base", "--is-ancestor", PIN.base.sha, PIN.head.sha]), "");
    save(path.join(out, "host-environment.json"), {
      env: environmentReceipt(process.env),
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpu: readFileSync("/proc/cpuinfo", "utf8"),
      os: readFileSync("/etc/os-release", "utf8"),
      memory: readFileSync("/proc/meminfo", "utf8"),
    });
    manifest.status = "prepared";
  } else {
    manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    assert.deepEqual(manifest.paths, paths);
    stages = manifest.stages ?? stages;
    assertNoAmbientCargo(paths.head, manifest.cargo_home);
    assertNoAmbientCargo(paths.base, manifest.cargo_home);
    sources();
    const context = {
      paths,
      out,
      manifest,
      command,
      checkpoint,
      sources,
      stages,
      owner,
      rehydrate,
      loadCaptures,
    };
    if (phase === "build") acquire(context);
    else if (phase === "capture") captureAll(context);
    else collect(context);
  }
} catch (error) {
  if (manifest) {
    manifest.status = "failed";
    manifest.failure = { message: error.message, stack: error.stack, phase };
  } else throw error;
  process.exitCode = 1;
} finally {
  if (manifest) {
    try {
      finalGuard();
      manifest.final_guards = "passed";
    } catch (error) {
      manifest.final_guards = "failed";
      manifest.guard_failure = { message: error.message, stack: error.stack };
      manifest.status = "failed";
      process.exitCode = 1;
    }
    manifest.stages = stages;
    manifest.ended_at = new Date().toISOString();
    checkpoint();
    save(
      path.join(out, `census-${phase}.json`),
      fileCensus(out).filter(
        (row) =>
          !row.file.startsWith("census-") &&
          !["manifest.json", "commands.jsonl"].includes(row.file),
      ),
    );
  }
}
