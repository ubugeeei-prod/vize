import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PIN, OWNER, ROLES, BUILD_ARGV, requireEnvironment } from "./state.mjs";
import { sources, overlay, guardSources, receipt } from "./custody.mjs";
import { recordedCommand } from "./commands.mjs";
import { authority, lockChecksum, archiveArgs, requireDownload } from "./archive.mjs";
import {
  validateBuild,
  retainCandidate,
  validateRuntime,
  dependencySource,
  requireImageBinding,
  requireBuildCensus,
} from "./contract.mjs";

const mode = process.argv[2];
assert(["prepare", "build", "inspect"].includes(mode));
const workspace = realpathSync(process.env.GITHUB_WORKSPACE);
const paths = Object.fromEntries(
  ["driver", ...ROLES].map((role) => [role, path.join(workspace, role)]),
);
const out = path.join(workspace, "markup-reuse-build-only"),
  manifestFile = path.join(out, "manifest.json");
const target = path.join(
  realpathSync(process.env.RUNNER_TEMP),
  `markup-reuse-build-only-${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}`,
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
    bootstrap_commands: [],
    errors: [],
    attempts: [],
    overlays: {},
    variants: {},
    plan: {
      normal_builds: 2,
      guest_executions: 0,
      list: 0,
      captures: 0,
      timing: 0,
      allocation: 0,
      RSS: 0,
      counters: 0,
      scope: "Static acquisition only, no functional or performance clearance",
    },
  };
} else {
  manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  assert.deepEqual(manifest.pin, PIN);
  assert.equal(manifest.driver_sha, process.env.DRIVER_SHA);
  assert.equal(manifest.phase, mode === "build" ? "prepared" : "both-normal-builds-validated");
}
const save = () => writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
save();
const failure = (error) => ({ name: error.name, message: error.message, stack: error.stack });
function command(
  label,
  executable,
  args,
  {
    cwd = paths.driver,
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
    assert.equal(raw.row.status, 0, `${label} failed; raw is retained`);
  }
  return { ...raw.row, stdout: raw.stdout, stderr: raw.stderr };
}
function guardSource() {
  guardSources(paths, manifest.sources_before, manifest.overlays, process.env.DRIVER_SHA);
}
function toolReceipt(file) {
  const resolved = realpathSync(file);
  return { requested: file, ...receipt(resolved) };
}
function guardedTools() {
  return manifest.tools_before.map((row) => toolReceipt(row.requested));
}
function guardArchive() {
  if (!manifest.dependency_archive) return;
  assert.equal(manifest.dependency_archive.file, path.join(out, "smallvec-1.16.3.crate"));
  assert.deepEqual(receipt(manifest.dependency_archive.file), manifest.dependency_archive);
  assert(manifest.archive_headers);
  assert.equal(manifest.archive_headers.file, path.join(out, "smallvec-archive.headers"));
  assert.deepEqual(receipt(manifest.archive_headers.file), manifest.archive_headers);
  assert.equal(manifest.archive_attempt.url, PIN.smallvec.archive.url);
  assert.equal(manifest.archive_attempt.expected_sha256, PIN.smallvec.archive.sha256);
  const rows = manifest.commands.filter((r) => r.label === "smallvec-archive");
  assert.equal(rows.length, 1);
  requireDownload(rows[0], out, readFileSync(manifest.archive_headers.file, "utf8"));
  authority(paths.base, manifest.dependency_archive.file);
  assert.equal(lockChecksum(paths.head), PIN.smallvec.archive.sha256);
}
function guardDependencies() {
  for (const row of Object.values(manifest.variants)) {
    if (row.metadata_validated) assert(row.dependency);
    if (row.dependency)
      assert.deepEqual(
        dependencySource(
          paths[row.role],
          row.build.dependency,
          manifest.dependency_archive.file,
          out,
          row.role,
        ),
        row.dependency,
      );
  }
}
function guardConfig() {
  if (manifest.host_cargo_config)
    assert.deepEqual(toolReceipt(manifest.host_cargo_config.requested), manifest.host_cargo_config);
}
function guardImages() {
  for (const [role, row] of Object.entries(manifest.variants))
    if (row.images) {
      requireImageBinding(row, role, path.join(target, role), out);
      validateRuntime(row.images);
      if (row.metadata_validated) {
        const commands = manifest.commands.filter((r) => r.label === `build-${role}-normal`);
        assert.equal(commands.length, 1);
        const raw = commands[0];
        assert.equal(raw.executable, "cargo");
        assert.deepEqual(raw.args, BUILD_ARGV);
        assert.equal(raw.cwd, paths[role]);
        assert.deepEqual(
          validateBuild(
            {
              ...raw,
              stdout: readFileSync(path.join(out, raw.stdout), "utf8"),
              stderr: readFileSync(path.join(out, raw.stderr), "utf8"),
            },
            paths[role],
            path.join(target, role),
            role,
          ),
          row.build,
        );
      }
    }
}
function completedWrapper(label) {
  const rows = manifest.bootstrap_commands.filter((r) => r.label === label);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 0);
  assert.equal(rows[0].signal, null);
  assert.equal(rows[0].error, null);
}
let complete = false;
try {
  requireEnvironment(process.env);
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  assert.equal(
    realpathSync(path.dirname(fileURLToPath(import.meta.url))),
    path.join(paths.driver, OWNER),
  );
  if (mode === "prepare") {
    manifest.sources_before = sources(paths, manifest.driver_sha);
    manifest.phase = "prepared";
  } else if (mode === "build") {
    completedWrapper("contract-controls");
    guardSource();
    assert(!existsSync(target));
    manifest.phase = "building";
    save();
    const rustcVersion = command("rustc-version", "rustc", ["-vV"]).stdout;
    assert.match(rustcVersion, /^release: 1\.100\.0$/mu);
    assert.match(rustcVersion, /^host: x86_64-unknown-linux-gnu$/mu);
    assert.match(command("cargo-version", "cargo", ["-vV"]).stdout, /^release: 1\.100\.0$/mu);
    command("kernel", "uname", ["-a"]);
    command("cpu", "lscpu", []);
    command("libc-version", "getconf", ["GNU_LIBC_VERSION"]);
    for (const name of ["nm", "objdump", "readelf", "curl"])
      command(`${name}-version`, `/usr/bin/${name}`, ["--version"]);
    const actualRust = [];
    for (const name of ["rustc", "cargo"])
      actualRust.push(
        command(`actual-${name}`, "rustup", [
          "which",
          name,
          "--toolchain",
          "1.100.0",
        ]).stdout.trim(),
      );
    manifest.tools_before = [
      ...actualRust,
      "/usr/bin/nm",
      "/usr/bin/objdump",
      "/usr/bin/readelf",
      "/usr/bin/curl",
      "/lib/x86_64-linux-gnu/libc.so.6",
      "/lib64/ld-linux-x86-64.so.2",
    ].map(toolReceipt);
    const cargoHome = process.env.CARGO_HOME || path.join(process.env.HOME, ".cargo");
    assert(!existsSync(path.join(cargoHome, "config")));
    const host = path.join(cargoHome, "config.toml"),
      config = readFileSync(host, "utf8");
    assert.deepEqual(
      config
        .split(/\r?\n/u)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("#")),
      ["gnu", "musl"].flatMap((libc) => [
        `[target.x86_64-unknown-linux-${libc}]`,
        'linker = "clang"',
        `rustflags = ["-Clink-arg=--ld-path=${path.join(process.env.RUNNER_TEMP, "wild-install/wild")}"]`,
      ]),
    );
    manifest.host_cargo_config = toolReceipt(host);
    manifest.tools_before.push(
      toolReceipt(path.join(process.env.RUNNER_TEMP, "wild-install/wild")),
    );
    manifest.environment = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(PATH|HOME|RUSTUP_HOME|RUSTUP_TOOLCHAIN|CARGO_(HOME|INCREMENTAL|BUILD_JOBS|TERM_COLOR)|RAYON_NUM_THREADS|RUNNER_(OS|ARCH)|GITHUB_(RUN_ID|RUN_ATTEMPT|WORKFLOW_SHA))$/u.test(
          key,
        ),
      ),
    );
    save();
    // One immutable public package read precedes both unchanged compiler builds.
    // Its content hash, not any private registry marker, supplies authority.
    assert.equal(lockChecksum(paths.base), lockChecksum(paths.head));
    const archive = path.join(out, "smallvec-1.16.3.crate"),
      headers = path.join(out, "smallvec-archive.headers");
    manifest.archive_attempt = {
      url: PIN.smallvec.archive.url,
      expected_sha256: PIN.smallvec.archive.sha256,
      status: "starting",
    };
    save();
    const downloaded = command("smallvec-archive", "/usr/bin/curl", archiveArgs(out), {
      required: false,
      readOutput: false,
      timeout: 130000,
    });
    manifest.archive_attempt.result = {
      status: downloaded.status,
      signal: downloaded.signal,
      error: downloaded.error,
      child_pid: downloaded.child_pid,
    };
    if (existsSync(archive)) manifest.dependency_archive = receipt(archive);
    if (existsSync(headers)) manifest.archive_headers = receipt(headers);
    save();
    requireDownload(downloaded, out, readFileSync(headers, "utf8"));
    guardArchive();
    manifest.archive_attempt.status = "verified-lock-transport";
    save();
    mkdirSync(target);
    for (const role of ROLES) {
      guardSource();
      guardConfig();
      guardArchive();
      guardDependencies();
      assert.deepEqual(guardedTools(), manifest.tools_before);
      const fresh = path.join(target, role);
      assert(!existsSync(fresh));
      const attempt = { role, target: fresh, status: "starting", builds: 1 };
      manifest.attempts.push(attempt);
      save();
      try {
        manifest.overlays[role] = overlay(paths, role);
        guardSource();
        save();
        const raw = command(`build-${role}-normal`, "cargo", BUILD_ARGV, {
          cwd: paths[role],
          env: { ...process.env, CARGO_TARGET_DIR: fresh },
          timeout: 1800000,
          required: false,
        });
        const row = { role, source: PIN[role], metadata_validated: false };
        manifest.variants[role] = row;
        row.images = retainCandidate(fresh, out, role);
        save();
        row.build = validateBuild(raw, paths[role], fresh, role);
        assert(row.images);
        validateRuntime(row.images);
        row.dependency = dependencySource(
          paths[role],
          row.build.dependency,
          manifest.dependency_archive.file,
          out,
          role,
          true,
        );
        row.metadata_validated = true;
        row.images.metadata_validated = true;
        attempt.status = "validated";
      } catch (error) {
        attempt.status = "failed";
        attempt.failure = failure(error);
        manifest.errors.push({ role, ...failure(error) });
      } finally {
        save();
      }
    }
    requireBuildCensus(manifest);
    manifest.phase = "both-normal-builds-validated";
  } else {
    completedWrapper("build-controller");
    requireBuildCensus(manifest);
    guardSource();
    guardConfig();
    guardArchive();
    guardDependencies();
    guardImages();
    assert.deepEqual(guardedTools(), manifest.tools_before);
    manifest.phase = "inspecting";
    save();
    for (const role of ROLES) {
      const variant = manifest.variants[role];
      assert(variant.metadata_validated);
      const elf = variant.images.retained.file;
      const notes = command(`notes-${role}`, "/usr/bin/readelf", ["--notes", elf]).stdout;
      const ids = [...notes.matchAll(/Build ID: ([a-f0-9]+)/gu)];
      assert.equal(ids.length, 1);
      variant.build_id = ids[0][1];
      for (const [name, exe, args] of [
        ["headers", "readelf", ["-hW", "-lW", "-dW", "-VW", elf]],
        ["symbols", "readelf", ["-sW", elf]],
        ["nm", "nm", ["-n", "-S", "-C", "--defined-only", elf]],
        ["disassembly", "objdump", ["-d", "-C", elf]],
        ["frames", "readelf", ["--debug-dump=frames", elf]],
      ])
        command(`${name}-${role}`, `/usr/bin/${exe}`, args, { timeout: 600000, readOutput: false });
      variant.static_complete = true;
      save();
    }
    complete = true;
  }
} catch (error) {
  manifest.errors.push(failure(error));
  manifest.phase = "failed";
  process.exitCode = 1;
} finally {
  const guards = [
    [
      "source",
      () => {
        if (manifest.sources_before) guardSource();
      },
    ],
    ["original-and-retained-images", guardImages],
    ["archive-transport", guardArchive],
    ["dependency-source", guardDependencies],
    ["host-config", guardConfig],
    [
      "tools",
      () => {
        if (manifest.tools_before) assert.deepEqual(guardedTools(), manifest.tools_before);
      },
    ],
    [
      "all-completed-command-streams",
      () => {
        for (const row of [...manifest.commands, ...manifest.bootstrap_commands])
          for (const kind of ["stdout", "stderr"]) {
            const r = receipt(path.join(out, row[kind]));
            assert.equal(r.bytes, row[`${kind}_bytes`]);
            assert.equal(r.sha256, row[`${kind}_sha256`]);
          }
      },
    ],
  ];
  manifest.final_guards ??= [];
  for (const [name, guard] of guards)
    try {
      guard();
      manifest.final_guards.push({ phase: mode, name, passed: true });
    } catch (error) {
      manifest.errors.push({ guard: name, ...failure(error) });
      manifest.phase = "failed";
      process.exitCode = 1;
    }
  if (manifest.errors.length) {
    manifest.phase = "failed";
    process.exitCode = 1;
  }
  if (complete && !manifest.errors.length) {
    requireBuildCensus(manifest);
    assert(ROLES.every((role) => manifest.variants[role].static_complete));
    manifest.phase = "complete-static-acquisition";
    manifest.protocol_complete = true;
  }
  manifest.qualified = false;
  manifest.updated_at = new Date().toISOString();
  save();
}
