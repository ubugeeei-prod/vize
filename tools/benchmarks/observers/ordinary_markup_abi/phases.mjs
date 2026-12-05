import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { ROLES, ARCHES, LEDGER, LAYOUT_TEST, variants, save } from "./state.mjs";
import { bytesAt, receipt, installOverlay, restoreLayout } from "./custody.mjs";
import { archiveArgs, requireDownload, authority } from "./archive.mjs";
import { requireBuildSet } from "./build-contract.mjs";
import { CASES } from "./catalog.mjs";
import {
  validateList,
  validateCapture,
  validateDifferential,
  validateCount,
  validatePrivate,
} from "./capture-contract.mjs";
import { validateGraphSet } from "./graphs.mjs";
import { preflight } from "./multilib.mjs";
import { environmentReceipt } from "./state.mjs";
import { toolReceipts, valgrindVersion } from "./tools.mjs";
import { buildOne, staticImage } from "./build.mjs";
export function acquire(context) {
  const { paths, out, manifest, command, checkpoint, sources, stages, owner } = context;
  assert.equal(manifest.status, "prepared");
  manifest.cost_environment = environmentReceipt(process.env);
  manifest.tools_before = toolReceipts();
  manifest.multilib = preflight(command);
  manifest.status = "building";
  checkpoint();
  for (const [label, exe, args] of [
    ["rustc-version", "rustc", ["-vV"]],
    ["cargo-version", "cargo", ["-V"]],
    ["gcc-version", "gcc", ["--version"]],
    ["libc-version", "ldd", ["--version"]],
    ["readelf-version", "/usr/bin/readelf", ["--version"]],
    ["nm-version", "/usr/bin/nm", ["--version"]],
    ["objdump-version", "/usr/bin/objdump", ["--version"]],
  ])
    command(label, exe, args);
  assert.match(
    readFileSync(path.join(out, "rustc-version.stdout"), "utf8"),
    /^release: 1\.100\.0$/mu,
  );
  assert.match(readFileSync(path.join(out, "cargo-version.stdout"), "utf8"), /^cargo 1\.100\.0 /u);
  manifest.compiler_files = {};
  for (const name of ["rustc", "cargo"]) {
    const raw = command(`actual-${name}-path`, "rustup", ["which", name]);
    assert.equal(raw.stderr, "");
    assert.match(raw.stdout, /^\/[^\n]+\n$/u);
    const invoked = raw.stdout.trim();
    assert(invoked.includes("/1.100.0"));
    manifest.compiler_files[name] = { invoked, physical: receipt(realpathSync(invoked)) };
  }
  manifest.valgrind_version = valgrindVersion(
    command("valgrind-version", "valgrind", ["--version"]),
  );
  const download = command("smallvec-archive-download", "/usr/bin/curl", archiveArgs(out));
  requireDownload(
    download.row,
    out,
    readFileSync(path.join(out, "smallvec-archive.headers"), "utf8"),
  );
  for (const role of ROLES) authority(paths[role], path.join(out, "smallvec-1.16.3.crate"));
  manifest.archive = receipt(path.join(out, "smallvec-1.16.3.crate"));
  checkpoint();
  for (const role of ROLES) {
    installOverlay(owner, paths[role], "layout", role);
    stages[role] = "layout";
  }
  manifest.stages = stages;
  checkpoint();
  sources();
  const layouts = [];
  for (const variant of variants(true)) {
    const actual = buildOne(context, variant);
    layouts.push(actual);
    const dir = path.join(out, `private-${variant.id}`);
    mkdirSync(dir);
    const raw = command(
      `capture-${variant.id}`,
      actual.runtime,
      ["--ignored", "--exact", LAYOUT_TEST, "--nocapture", "--test-threads=1"],
      { env: { ...process.env, ORDINARY_ABI_PRIVATE_DIR: dir }, timeout: 600000 },
    );
    const packet = validatePrivate(raw, dir, actual);
    manifest.private_captures.push({ ...packet, command: raw.row });
    checkpoint();
    staticImage(context, actual);
  }
  requireBuildSet(layouts, variants(true));
  for (const row of manifest.private_captures)
    assert.deepEqual(
      row.case_hashes,
      manifest.private_captures[0].case_hashes,
      "all complete private original-descents source/arch equality",
    );
  for (const role of ROLES) {
    restoreLayout(paths[role], role);
    stages[role] = "clean";
  }
  manifest.stages = stages;
  sources();
  manifest.layout_restored_sources = sources();
  checkpoint();
  for (const role of ROLES) {
    installOverlay(owner, paths[role], "examples", role);
    stages[role] = "examples";
  }
  manifest.stages = stages;
  sources();
  const publicBuilds = [];
  for (const variant of variants()) {
    const actual = buildOne(context, variant);
    publicBuilds.push(actual);
    staticImage(context, actual);
  }
  requireBuildSet(publicBuilds, variants());
  manifest.status = "built";
}
export function captureAll(context) {
  const { out, manifest, command, checkpoint, rehydrate, loadCaptures } = context;
  assert.equal(manifest.status, "built");
  const all = rehydrate(),
    builds = all.filter((row) => !row.layout);
  requireBuildSet(builds, variants());
  manifest.status = "capturing";
  checkpoint();
  for (const build of builds) {
    validateList(command(`list-${build.id}`, build.runtime, ["list"]), build);
    for (const case_ of CASES) {
      const dir = path.join(out, `capture-${build.id}-${case_.id}`);
      mkdirSync(dir);
      const raw = command(`packet-${build.id}-${case_.id}`, build.runtime, [
        "capture",
        case_.id,
        dir,
      ]);
      const capture = validateCapture(raw, dir, build, case_);
      const layout = manifest.private_captures.find(
        (row) => row.build_id === `${build.role}-${build.arch}-layout`,
      ).metadata.layout;
      assert.deepEqual(capture.value.public_layout, {
        requirements: layout.requirements,
        ranked: layout.ranked,
      });
      manifest.captures.push({ ...capture, command: raw.row });
      checkpoint();
    }
  }
  const captures = loadCaptures(builds);
  manifest.references = validateDifferential(captures, builds);
  manifest.status = "captured";
}
export function collect(context) {
  const { out, manifest, command, checkpoint, rehydrate, loadCaptures } = context;
  assert.equal(manifest.status, "captured");
  const builds = rehydrate().filter((row) => !row.layout);
  requireBuildSet(builds, variants());
  const captures = loadCaptures(builds);
  manifest.references = validateDifferential(captures, builds);
  assert.equal(manifest.private_captures.length, 4);
  manifest.status = "collecting";
  checkpoint();
  for (const arch of ARCHES)
    for (const case_ of CASES)
      for (const role of ROLES) {
        const build = builds.find((row) => row.id === `${role}-${arch}-instrumented`),
          capture = captures.find((row) => row.build_id === build.id && row.case_id === case_.id);
        const raw = command(`count-${build.id}-${case_.id}`, build.runtime, [
          "count",
          case_.id,
          capture.dir,
        ]);
        const value = validateCount(raw, build, case_, capture);
        manifest.counts.push({ build_id: build.id, case_id: case_.id, command: raw.row, value });
        checkpoint();
      }
  for (const arch of ARCHES)
    for (const case_ of CASES)
      for (const role of ROLES) {
        const build = builds.find((row) => row.id === `${role}-${arch}-normal`),
          capture = captures.find((row) => row.build_id === build.id && row.case_id === case_.id),
          dir = path.join(out, `graphs-${build.id}-${case_.id}`);
        mkdirSync(dir);
        const args = [
          "--tool=callgrind",
          "--dump-instr=yes",
          "--collect-jumps=yes",
          "--separate-threads=yes",
          "--trace-children=no",
          `--callgrind-out-file=${dir}/callgrind.out.%p`,
          `--log-file=${dir}/valgrind.log.%p`,
          build.runtime,
          "counter",
          case_.id,
          capture.dir,
        ];
        const pending = {
          build_id: build.id,
          case_id: case_.id,
          dir,
          status: "starting",
          expected_parent_pid: process.pid,
        };
        manifest.graphs.push(pending);
        checkpoint();
        const raw = command(`counter-${build.id}-${case_.id}`, "valgrind", args, {
          required: false,
          timeout: 600000,
        });
        pending.command = raw.row;
        pending.status = "returned";
        checkpoint();
        pending.value = validateCount(raw, build, case_, capture);
        const files = readdirSync(dir)
          .sort()
          .map((name) => ({ name, bytes: bytesAt(dir, name) }));
        const parsed = validateGraphSet(
          files.filter((row) => row.name.startsWith("callgrind.out.")),
          files.filter((row) => row.name.startsWith("valgrind.log.")),
          {
            pid: raw.row.child_pid,
            parent_pid: process.pid,
            command: [build.runtime, "counter", case_.id, capture.dir].join(" "),
            arm: role,
          },
        );
        assert.equal(parsed.log.version, manifest.valgrind_version);
        assert.equal(files.length, parsed.threads.length + parsed.placeholders.length + 1);
        const analysis = path.join(dir, "analysis.json");
        save(analysis, parsed);
        pending.analysis = receipt(analysis);
        pending.files = files.map((row) => receipt(path.join(dir, row.name)));
        pending.whole_process_Ir = parsed.whole_process_Ir;
        pending.status = "complete";
        checkpoint();
      }
  assert.equal(manifest.counts.length, 64);
  assert.equal(manifest.graphs.length, LEDGER.normal_Ir_processes);
  manifest.status = "complete";
  manifest.measurement_scope = {
    calls_per_process: 16,
    cold_calls: 1,
    warm_calls: 15,
    instrumented_processes: 64,
    whole_process_normal_Ir_processes: 64,
    normal_Ir_pointer_bits: [64, 32],
    zero_latency: true,
    zero_RSS: true,
    whole_process_includes:
      "registry, fixture I/O, setup, lib/runtime, summaries, destruction; never a routine-only timing window",
    qualified: false,
  };
}
