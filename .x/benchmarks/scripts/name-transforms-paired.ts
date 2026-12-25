/** Actual vize_shared_lib consumers, isolated source builds, AB/BA timing and separate allocation/PMU profiles. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { captureSourceOperationPerf, sourcePerfEnvironment } from "./source-operation-perf.ts";
import { calibrateSourcePmu } from "./source-pmu-calibration.ts";
import {
  predatesRoleMove,
  recordedLockIdentity,
  sourceCrate,
  sourceDependency,
  sourcePath,
} from "./role-move-consumer.ts";

const root = resolve(import.meta.dirname, "../../..");
const out = join(process.env.RUNNER_TEMP!, "name-transforms");
const operations = ["camelize", "capitalize", "handler", "hyphenate"];
const shapes = ["plain", "delimited", "unicode", "long"];
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const json = (file: string, value: unknown) =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const execute = (program: string, args: string[], cwd = root) =>
  execFileSync(program, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
// Cargo validates the complete lockfile. Read only its quoted package identity
// fields here; dependency selection and TOML interpretation remain Cargo's job.
function lockPackages(file: string): Array<Record<string, string>> {
  const text = readFileSync(file, "utf8");
  assert.match(text, /^version = 4$/mu);
  return text
    .split(/^\[\[package\]\]$/mu)
    .slice(1)
    .map((block) => {
      const fields: Record<string, string> = {};
      const body = block.split(/^\[/mu)[0];
      for (const field of ["name", "version", "source", "checksum"]) {
        const value = body.match(new RegExp(`^${field} = ("[^"\\n]*")$`, "mu"))?.[1];
        if (value !== undefined) fields[field] = JSON.parse(value) as string;
      }
      assert.ok(fields.name && fields.version, "complete Cargo package identity required");
      return fields;
    });
}

function build(side: string, source: string, sourceSha: string) {
  const consumer = join(out, side);
  // A head across the role-folder move names its crates differently, so it
  // resolves its own lock; the package identities are compared afterwards.
  const ownLock =
    side === "base" || predatesRoleMove(join(out, "base-source")) !== predatesRoleMove(source);
  mkdirSync(consumer);
  const sourceFile = join(root, ".x/benchmarks/src/name_transforms.rs");
  copyFileSync(sourceFile, join(consumer, "main.rs"));
  writeFileSync(
    join(consumer, "Cargo.toml"),
    `[package]\nname="vize_name_bench"\nversion="0.0.0"\nedition="2024"\n[workspace]\n[dependencies]\n${sourceDependency(source, "vize_shared_lib", "shared/lib")}\n[features]\nallocation-probe=[]\n[[bin]]\nname="name-transforms"\npath="main.rs"\n[profile.release]\nopt-level=3\nlto="fat"\ncodegen-units=1\ndebug=1\npanic="unwind"\n`,
  );
  copyFileSync(
    ownLock ? join(source, "Cargo.lock") : join(out, "base/Cargo.lock"),
    join(consumer, "Cargo.lock"),
  );
  const env = {
    ...process.env,
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "8",
    RUSTFLAGS: "-C force-frame-pointers=yes",
  };
  const binaries: Record<string, { path: string; sha256: string }> = {};
  for (const mode of ["normal", "allocation"]) {
    const args = [
      "build",
      "--release",
      "--manifest-path",
      join(consumer, "Cargo.toml"),
      "--target-dir",
      join(consumer, "target"),
      "--message-format=json-render-diagnostics",
    ];
    if (!ownLock || mode === "allocation") args.push("--locked");
    if (mode === "allocation") args.push("--features", "allocation-probe");
    const result = spawnSync("cargo", args, {
      cwd: consumer,
      env,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    writeFileSync(join(consumer, `${mode}-build.jsonl`), result.stdout ?? "");
    writeFileSync(join(consumer, `${mode}-build.stderr`), result.stderr ?? "");
    assert.ifError(result.error);
    assert.equal(result.status, 0, `${side}/${mode}: ${result.stderr}`);
    const binary = join(consumer, `name-transforms-${mode}`);
    copyFileSync(join(consumer, "target/release/name-transforms"), binary);
    binaries[mode] = { path: binary, sha256: hash(readFileSync(binary)) };
    json(join(consumer, `${mode}-recipe.json`), {
      program: "cargo",
      args,
      cwd: consumer,
      rustflags: env.RUSTFLAGS,
      jobs: env.CARGO_BUILD_JOBS,
    });
  }
  const allowed = new Set(
    lockPackages(join(source, "Cargo.lock")).map((p) =>
      JSON.stringify([p.name, p.version, p.source ?? null, p.checksum ?? null]),
    ),
  );
  for (const p of lockPackages(join(consumer, "Cargo.lock"))) {
    if (p.name !== "vize_name_bench")
      assert.ok(
        allowed.has(JSON.stringify([p.name, p.version, p.source ?? null, p.checksum ?? null])),
        `dependency outside authentic source lock: ${p.name}`,
      );
  }
  const metadata = JSON.parse(
    execute("cargo", [
      "metadata",
      "--manifest-path",
      join(consumer, "Cargo.toml"),
      "--locked",
      "--format-version",
      "1",
    ]),
  );
  const sharedLib = sourceCrate(source, "vize_shared_lib");
  const foundation = metadata.packages.find((p: { name: string }) => p.name === sharedLib);
  assert.equal(foundation.manifest_path, sourcePath(source, "shared/lib/Cargo.toml"));
  json(join(consumer, "metadata.json"), metadata);
  return {
    source,
    sourceSha,
    consumer,
    binaries,
    carrierSha256: hash(readFileSync(sourceFile)),
    lockSha256: hash(readFileSync(join(consumer, "Cargo.lock"))),
    lockIdentity: recordedLockIdentity(
      lockPackages(join(consumer, "Cargo.lock")),
      "vize_name_bench",
    ),
    generalSha256: hash(readFileSync(sourcePath(source, "shared/lib/src/general.rs"))),
  };
}

function prepare() {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.ok(!existsSync(out), "fresh output required");
  mkdirSync(out);
  const builds: Record<string, ReturnType<typeof build>> = {};
  for (const side of ["base", "head"]) {
    const sha = process.env[`${side.toUpperCase()}_SHA`]!;
    assert.match(sha, /^[0-9a-f]{40}$/);
    execute("git", ["fetch", "--no-tags", "--depth=1", "origin", sha]);
    const source = join(out, `${side}-source`);
    execute("git", ["worktree", "add", "--detach", source, sha]);
    assert.equal(execute("git", ["rev-parse", "HEAD"], source).trim(), sha);
    builds[side] = build(side, source, sha);
  }
  if (predatesRoleMove(builds.base.source) === predatesRoleMove(builds.head.source))
    assert.equal(builds.base.lockSha256, builds.head.lockSha256);
  else assert.equal(builds.base.lockIdentity, builds.head.lockIdentity);
  json(join(out, "builds.json"), {
    builds,
    rustc: execute("rustc", ["-Vv"]),
    cargo: execute("cargo", ["-V"]),
    driver: process.env.GITHUB_SHA,
    run: process.env.GITHUB_RUN_ID,
  });
}

type Sample = {
  side: string;
  operation: string;
  shape: string;
  pair: number;
  ns: number;
  cpuNs: number;
  packet: string;
  checksum: number;
  calls: number;
  allocation: unknown;
  resourceText: string;
};
function measure() {
  const manifest = JSON.parse(readFileSync(join(out, "builds.json"), "utf8"));
  const samples: Sample[] = [];
  const allocations: Sample[] = [];
  const invoke = (side: string, operation: string, shape: string, pair: number, mode: string) => {
    const file = join(out, `${side}-${mode}-${operation}-${shape}-${pair}.time`);
    const binary = manifest.builds[side].binaries[mode];
    assert.equal(hash(readFileSync(binary.path)), binary.sha256);
    const args = [
      "-f",
      "%U %S %M %F %R %c %w",
      "-o",
      file,
      binary.path,
      operation,
      shape,
      mode === "normal" ? "100000" : "128",
    ];
    const result = spawnSync("/usr/bin/time", args, { encoding: "utf8" });
    const key = `${side}-${mode}-${operation}-${shape}-${pair}`;
    writeFileSync(join(out, `${key}.stdout`), result.stdout ?? "");
    writeFileSync(join(out, `${key}.stderr`), result.stderr ?? "");
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return {
      side,
      operation,
      shape,
      pair,
      ...JSON.parse(result.stdout),
      resourceText: readFileSync(file, "utf8"),
    } as Sample;
  };
  for (const operation of operations)
    for (const shape of shapes) {
      for (let pair = 0; pair < 9; pair++) {
        const current = (pair % 2 ? ["head", "base"] : ["base", "head"]).map((side) =>
          invoke(side, operation, shape, pair, "normal"),
        );
        assert.deepEqual(
          current.map((row) => [row.packet, row.checksum, row.calls]),
          [0, 1].map(() => [current[0].packet, current[0].checksum, current[0].calls]),
        );
        samples.push(...current);
        json(join(out, "samples.json"), samples);
      }
      const probes = ["base", "head"].map((side) =>
        invoke(side, operation, shape, 0, "allocation"),
      );
      assert.equal(probes[0].packet, probes[1].packet);
      allocations.push(...probes);
      json(join(out, "allocations.json"), allocations);
    }
  json(join(out, "environment.json"), sourcePerfEnvironment());
  console.log(
    `Verified ${samples.length} normal samples and ${allocations.length} separate allocation probes`,
  );
  const perf = process.env.PERF_BIN;
  if (!perf) {
    json(join(out, "perf-unavailable.json"), { reason: "PERF_BIN unavailable" });
    return;
  }
  const calibration = join(out, "calibration");
  calibrateSourcePmu({
    binary: join(out, "pmu-control"),
    perf,
    out: calibration,
    rounds: 3,
    iterations: 200000,
  });
  for (const side of ["base", "head"])
    for (const mode of ["record", "stat"] as const) {
      const binary = manifest.builds[side].binaries.normal;
      const result = captureSourceOperationPerf({
        mode,
        perfExecutable: perf,
        outputDir: join(out, `${side}-perf-${mode}`),
        command: {
          executable: binary.path,
          args: ["camelize", "long", "2000000"],
          cwd: out,
          env: {},
        },
        identity: {
          source: manifest.builds[side].sourceSha,
          scope: "standalone Rust names; separate diagnostic invocation",
        },
        calibrationPath: join(calibration, "calibration.json"),
      });
      json(join(out, `${side}-perf-${mode}-result.json`), result);
    }
}

function setupPerf() {
  const commands = [
    ["apt-get", "update", "-qq"],
    ["apt-get", "install", "-y", "--no-install-recommends", "linux-tools-generic", "libc6-dbg"],
    [
      "sysctl",
      "-w",
      "kernel.perf_event_paranoid=-1",
      "kernel.kptr_restrict=0",
      "kernel.perf_event_max_stack=1024",
    ],
  ];
  const results = commands.map((args) => {
    const result = spawnSync("sudo", args, { encoding: "utf8" });
    return {
      args,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      error: result.error?.message,
    };
  });
  json(join(out, "perf-setup.json"), results);
  const perf = spawnSync(
    "sh",
    [join(root, ".x/benchmarks/scripts/name-transforms-programs/find-perf.sh")],
    { encoding: "utf8" },
  );
  if (perf.status === 0 && perf.stdout)
    appendFileSync(process.env.GITHUB_ENV!, `PERF_BIN=${perf.stdout}\n`);
}

if (process.argv[2] === "prepare") prepare();
else if (process.argv[2] === "setup-perf") setupPerf();
else if (process.argv[2] === "measure-on-core") measure();
else if (process.argv[2] === "measure") {
  const list = readFileSync("/proc/self/status", "utf8").match(
    /^Cpus_allowed_list:\s*(.+)$/mu,
  )?.[1];
  const cpu = list?.split(/[,-]/u)[0];
  assert.match(cpu!, /^\d+$/);
  const result = spawnSync(
    "taskset",
    ["-c", cpu!, process.execPath, fileURLToPath(import.meta.url), "measure-on-core"],
    { stdio: "inherit" },
  );
  assert.ifError(result.error);
  process.exitCode = result.status ?? 1;
} else throw new Error("expected prepare or measure");
