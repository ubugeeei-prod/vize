/** Authentic scoped-CSS consumers: separate fresh-process and warm pairs, allocator witnesses. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  predatesRoleMove,
  recordedLockIdentity,
  sourceCrate,
  sourceDependency,
  sourcePath,
} from "./role-move-consumer.ts";
import { sourcePerfEnvironment } from "./source-operation-perf.ts";

const root = resolve(import.meta.dirname, "../../..");
const out = join(process.env.RUNNER_TEMP!, "scoped-css");
const shapes = ["plain", "unicode", "media", "keyframes", "vendor", "quoted", "large"];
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
  const sourceFile = join(root, ".x/benchmarks/src/scoped_css.rs");
  copyFileSync(sourceFile, join(consumer, "main.rs"));
  writeFileSync(
    join(consumer, "Cargo.toml"),
    `[package]\nname="vize_scoped_css_bench"\nversion="0.0.0"\nedition="2024"\n[workspace]\n[dependencies]\n${sourceDependency(source, "vize_shared_lib", "shared/lib")}\n${sourceDependency(source, "vize_compiler_sfc", "compiler/sfc")}\nmimalloc="=0.1.52"\n[features]\nallocation-probe=[]\n[[bin]]\nname="scoped-css"\npath="main.rs"\n[profile.release]\nopt-level=3\nlto="fat"\ncodegen-units=1\ndebug=1\npanic="unwind"\n`,
  );
  copyFileSync(
    ownLock ? join(source, "Cargo.lock") : join(out, "base/Cargo.lock"),
    join(consumer, "Cargo.lock"),
  );
  const env = {
    ...process.env,
    CARGO_INCREMENTAL: "0",
    CARGO_BUILD_JOBS: "24",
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
    const binary = join(consumer, `scoped-css-${mode}`);
    copyFileSync(join(consumer, "target/release/scoped-css"), binary);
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
    if (p.name !== "vize_scoped_css_bench")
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
  const sfcCompiler = sourceCrate(source, "vize_compiler_sfc");
  const atelier = metadata.packages.find((p: { name: string }) => p.name === sfcCompiler);
  assert.equal(atelier.manifest_path, sourcePath(source, "compiler/sfc/Cargo.toml"));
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
      "vize_scoped_css_bench",
    ),
    keyframesSha256: hash(readFileSync(sourcePath(source, "compiler/sfc/src/style/keyframes.rs"))),
    styleSha256: hash(readFileSync(sourcePath(source, "compiler/sfc/src/style.rs"))),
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
    driverSha256: hash(readFileSync(fileURLToPath(import.meta.url))),
    run: process.env.GITHUB_RUN_ID,
  });
}

type Sample = {
  side: string;
  shape: string;
  pair: number;
  rounds: number;
  coldNs: number;
  coldCpuNs: number;
  warmNs: number;
  warmCpuNs: number;
  packet: string;
  inputPacket: string;
  checksum: number;
  returnedCapacity: number;
  coldAllocation: unknown;
  warmAllocation: unknown;
  resourceText: string;
};
function measure() {
  const manifest = JSON.parse(readFileSync(join(out, "builds.json"), "utf8"));
  const samples: Sample[] = [];
  const allocations: Sample[] = [];
  const invoke = (side: string, shape: string, pair: number, mode: string) => {
    const key = `${side}-${mode}-${shape}-${pair}`;
    const resource = join(out, `${key}.time`);
    const binary = manifest.builds[side].binaries[mode];
    assert.equal(hash(readFileSync(binary.path)), binary.sha256);
    const result = spawnSync(
      "/usr/bin/time",
      [
        "-f",
        "%U %S %M %F %R %c %w",
        "-o",
        resource,
        binary.path,
        shape,
        mode === "normal" ? "32768" : "64",
      ],
      {
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    writeFileSync(join(out, `${key}.stdout`), result.stdout ?? "");
    writeFileSync(join(out, `${key}.stderr`), result.stderr ?? "");
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const row = JSON.parse(result.stdout);
    for (const field of ["coldNs", "coldCpuNs", "warmNs", "warmCpuNs"])
      assert.ok(Number.isSafeInteger(row[field]) && row[field] > 0, `${key}/${field}`);
    assert.equal(row.checksum, (row.packet.length / 2) * row.rounds);
    return { side, shape, pair, ...row, resourceText: readFileSync(resource, "utf8") } as Sample;
  };
  for (const shape of shapes) {
    let expected: unknown;
    const verify = (row: Sample) => {
      const semantic = [row.inputPacket, row.packet, row.returnedCapacity];
      if (!expected) expected = semantic;
      assert.deepEqual(semantic, expected, `complete output/capacity mismatch: ${shape}`);
    };
    for (let pair = 0; pair < 9; pair++) {
      for (const side of pair % 2 ? ["head", "base"] : ["base", "head"]) {
        const row = invoke(side, shape, pair, "normal");
        verify(row);
        samples.push(row);
        json(join(out, "samples.json"), samples);
      }
    }
    for (const side of ["base", "head"]) {
      const row = invoke(side, shape, 0, "allocation");
      verify(row);
      allocations.push(row);
      json(join(out, "allocations.json"), allocations);
    }
  }
  const median = (values: number[]) =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const summary = shapes.map((shape) => ({
    shape,
    pairs: 9,
    metrics: Object.fromEntries(
      ["coldNs", "coldCpuNs", "warmNs", "warmCpuNs"].map((field) => {
        const rows = samples.filter((row) => row.shape === shape);
        const ratios = Array.from({ length: 9 }, (_, pair) => {
          const current = rows.filter((row) => row.pair === pair);
          const base = current.find((row) => row.side === "base")!;
          const head = current.find((row) => row.side === "head")!;
          return Number(head[field as keyof Sample]) / Number(base[field as keyof Sample]);
        });
        return [
          field,
          {
            baseMedian: median(
              rows.filter((r) => r.side === "base").map((r) => Number(r[field as keyof Sample])),
            ),
            headMedian: median(
              rows.filter((r) => r.side === "head").map((r) => Number(r[field as keyof Sample])),
            ),
            medianPairedRatio: median(ratios),
            allPairedRatios: ratios,
          },
        ];
      }),
    ),
  }));
  json(join(out, "summary.json"), {
    summary,
    timingScope:
      "untraced standalone authentic apply_scoped_css consumer; mimalloc, fat LTO, 1 CGU; each pair is fresh process first call plus warmed batch",
    allocationScope:
      "separate observer image; calls/requested/released are allocator traffic, not RSS; cold output remains live at snapshot; warmed outputs dropped inside interval",
    rssScope:
      "GNU time maximum process RSS includes setup, warmup and semantic packet formatting; not retained CSS bytes",
    limitations:
      "9 descriptive paired ratios; no whole compiler or hardware PMU speed claim. Process CPU uses checked nanosecond CLOCK_PROCESS_CPUTIME_ID, not rounded GNU time CPU fields.",
  });
  json(join(out, "environment.json"), sourcePerfEnvironment());
  console.log(
    `Verified ${samples.length} normal samples and ${allocations.length} separate allocation witnesses`,
  );
}
if (process.argv[2] === "prepare") prepare();
else if (process.argv[2] === "measure-on-core") measure();
else if (process.argv[2] === "measure") {
  const allowed = readFileSync("/proc/self/status", "utf8").match(
    /^Cpus_allowed_list:\s*(.+)$/mu,
  )?.[1];
  const cpu = allowed?.split(/[,-]/u)[0];
  assert.match(cpu!, /^\d+$/);
  json(join(out, "affinity.json"), { allowed, selected: cpu });
  const result = spawnSync(
    "taskset",
    ["-c", cpu!, process.execPath, fileURLToPath(import.meta.url), "measure-on-core"],
    { stdio: "inherit" },
  );
  assert.ifError(result.error);
  process.exitCode = result.status ?? 1;
} else throw new Error("expected prepare or measure");
