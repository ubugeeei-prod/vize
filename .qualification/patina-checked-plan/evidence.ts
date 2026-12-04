import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  parseCallgrind,
  parseIdentities,
} from "../../tools/benchmarks/scripts/instruction-counts-lib.mjs";

export function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
export function text(file: string): string {
  assert(fs.statSync(file).size <= 64 * 1024 * 1024);
  return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
}
export const json = (file: string): unknown => JSON.parse(text(file));
export function hash(file: string): string {
  const h = createHash("sha256"),
    buffer = Buffer.alloc(64 * 1024),
    fd = fs.openSync(file, "r");
  try {
    for (;;) {
      const n = fs.readSync(fd, buffer);
      if (!n) break;
      h.update(buffer.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}
export function save(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function selectBinary(raw: string, source: string, target: string) {
  const rows = raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => object(JSON.parse(line)));
  const strings = (value: unknown) =>
    assert(Array.isArray(value) && value.every((v) => typeof v === "string"));
  for (const row of rows) {
    assert(typeof row.reason === "string");
    if (row.reason === "build-finished") {
      assert.equal(typeof row.success, "boolean");
      continue;
    }
    assert(typeof row.package_id === "string");
    if (row.reason === "build-script-executed") {
      for (const field of ["linked_libs", "linked_paths", "cfgs"]) strings(row[field]);
      assert(typeof row.out_dir === "string");
      assert(
        Array.isArray(row.env) &&
          row.env.every(
            (v) => Array.isArray(v) && v.length === 2 && v.every((s) => typeof s === "string"),
          ),
      );
      continue;
    }
    const info = object(row.target);
    assert(typeof info.name === "string" && typeof info.src_path === "string");
    strings(info.kind);
    assert(Array.isArray(info.kind) && info.kind.length > 0);
    if (row.reason === "compiler-artifact") {
      const profile = object(row.profile);
      strings(row.features);
      strings(row.filenames);
      assert(
        typeof profile.opt_level === "string" &&
          typeof profile.debug_assertions === "boolean" &&
          typeof profile.test === "boolean" &&
          typeof profile.overflow_checks === "boolean",
      );
      assert(typeof row.fresh === "boolean");
      assert(row.executable === null || typeof row.executable === "string");
    } else if (row.reason === "compiler-message") {
      const message = object(row.message);
      assert(typeof message.level === "string");
      assert(message.rendered === null || typeof message.rendered === "string");
      assert(Array.isArray(message.spans) && Array.isArray(message.children));
    } else throw new Error("unknown Cargo JSON reason");
  }
  assert.equal(rows.filter((row) => row.reason === "build-finished").length, 1);
  assert.equal(rows.at(-1)?.reason, "build-finished");
  assert.equal(rows.at(-1)?.success, true);
  const matches = rows.filter(
    (row) =>
      row.reason === "compiler-artifact" &&
      object(row.target).name === "vize_maestro" &&
      row.executable !== null,
  );
  assert.equal(matches.length, 1, "exactly one actual Maestro lib-test Cargo artifact");
  const row = matches[0]!,
    info = object(row.target),
    profile = object(row.profile);
  assert.equal(row.fresh, false, "fresh independent target required");
  assert(typeof row.package_id === "string");
  // Cargo1.100's actual retained IDs use path+file:///.../crate#VERSION.
  const workspacePackage = /^\[workspace\.package\]\r?\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(
    text(path.join(source, "Cargo.toml")),
  );
  assert(workspacePackage);
  const version = /^version\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"\s*$/m.exec(workspacePackage[1]!);
  assert(version);
  assert.equal(
    row.package_id,
    "path+" + pathToFileURL(path.join(source, "crates/vize_maestro")).href + "#" + version[1],
  );
  assert.deepEqual(info.kind, ["lib"]);
  assert.equal(info.src_path, path.join(source, "crates/vize_maestro/src/lib.rs"));
  assert.equal(profile.test, true);
  assert.equal(profile.debug_assertions, false);
  assert.equal(profile.opt_level, "3");
  assert(Array.isArray(row.features));
  assert.deepEqual([...row.features].sort(), [
    "default",
    "glyph",
    "micro-profiling",
    "native",
    "retained-program",
  ]);
  const executable = row.executable;
  assert(typeof executable === "string" && path.isAbsolute(executable));
  assert.equal(fs.realpathSync(executable), executable);
  // Reuse the original cb0 ownership boundary, not an assumed Cargo layout.
  const profileRoot = path.join(target, "ci-opt");
  assert.equal(fs.realpathSync(profileRoot), profileRoot);
  const relative = path.relative(profileRoot, executable);
  assert(
    relative && !relative.startsWith("..") && !path.isAbsolute(relative),
    "foreign Cargo target/profile",
  );
  assert(Array.isArray(row.filenames) && row.filenames.includes(executable));
  assert.match(path.basename(executable), /^vize_maestro-[a-f0-9]+$/);
  assert(fs.statSync(executable).isFile() && (fs.statSync(executable).mode & 0o111) !== 0);
  const fd = fs.openSync(executable, "r"),
    header = Buffer.alloc(4);
  try {
    assert.equal(fs.readSync(fd, header, 0, 4, 0), 4);
  } finally {
    fs.closeSync(fd);
  }
  assert.deepEqual(header, Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
  return {
    executable,
    sha256: hash(executable),
    bytes: fs.statSync(executable).size,
    cargoArtifact: row,
  };
}
export function requireRustPass(stdout: string, name: string) {
  assert(stdout.includes(`test ${name} ... ok`), "actual exact test must execute");
  assert.match(stdout, /test result: ok\. 1 passed; 0 failed; 0 ignored;/);
}
function markers(stderr: string, prefix: string): unknown[] {
  return stderr
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => {
      const value: unknown = JSON.parse(line.slice(prefix.length));
      return value;
    });
}
export function requireAllocator(stderr: string) {
  const found = markers(stderr, "VIZE_CHECKED_PLAN_ALLOCATOR ");
  assert.equal(found.length, 1);
  const admission = object(found[0]);
  assert.equal(admission.kind, "CountingAllocator<ProfilingAllocator<System>>");
  assert.equal(admission.actualHooksVerified, true);
  assert.equal(admission.productionAllocatorLatencyClaim, false);
  const metric = (
    calls: number,
    reallocations: number,
    requestedBytes: number,
    releasedBytes: number,
    liveDeltaBytes: number,
    peakBytesOverStart: number,
  ) => ({
    calls,
    reallocations,
    requestedBytes,
    releasedBytes,
    liveDeltaBytes,
    peakBytesOverStart,
  });
  assert.deepEqual(admission.empty, metric(0, 0, 0, 0, 0, 0));
  assert.deepEqual(admission.positive, metric(1, 0, 257, 0, 257, 257));
  assert.deepEqual(admission.reallocated, metric(2, 1, 771, 257, 514, 514));
  assert.deepEqual(admission.released, metric(1, 0, 257, 257, 0, 257));
  return admission;
}
export function instructionDumps(directory: string, stderr: string, expected: string[]) {
  const parsedIdentities: unknown = parseIdentities(stderr);
  assert(parsedIdentities instanceof Map);
  const identityNames: unknown[] = [...parsedIdentities.keys()];
  assert(identityNames.every((value): value is string => typeof value === "string"));
  const files = fs.readdirSync(directory);
  assert(
    files.length > 0 && files.every((name) => /^callgrind(?:\.\d+)?$/.test(name)),
    "unknown or missing Callgrind members",
  );
  const dumps: Record<string, number> = {};
  for (const file of files) {
    const raw: unknown = parseCallgrind(text(path.join(directory, file)));
    if (raw === null) continue;
    const row = object(raw);
    assert(typeof row.bench_id === "string" && typeof row.instructions === "number");
    assert(!Object.hasOwn(dumps, row.bench_id));
    dumps[row.bench_id] = row.instructions;
  }
  assert.deepEqual(Object.keys(dumps).sort(), [...expected].sort());
  assert.deepEqual(identityNames.sort(), [...expected].sort());
  return dumps;
}
export function observations(stderr: string, mode: string, expected: string[]) {
  requireAllocator(stderr);
  const rows = markers(stderr, "VIZE_CHECKED_PLAN_OBSERVATION ").map(object);
  assert.equal(rows.length, expected.length);
  assert.deepEqual(
    rows.map((row) => row.case),
    expected,
    "fixed whole sequence required",
  );
  for (const row of rows) {
    assert.equal(row.mode, mode);
    assert.equal(row.qualified, false);
    const input = object(row.input);
    for (const key of ["sourceSha256", "suppliedBodySha256", "editsSha256"])
      assert(typeof input[key] === "string" && /^[a-f0-9]{64}$/.test(input[key]));
    assert(Number.isSafeInteger(input.editCount) && Number(input.editCount) >= 0);
    if (mode === "allocations") {
      const metrics = object(row.metrics);
      assert.deepEqual(
        Object.keys(metrics).sort(),
        [
          "calls",
          "reallocations",
          "requestedBytes",
          "releasedBytes",
          "liveDeltaBytes",
          "peakBytesOverStart",
        ].sort(),
      );
      for (const value of Object.values(metrics))
        assert(Number.isSafeInteger(value) && Number(value) >= 0);
    } else assert.equal(row.metrics, null);
  }
  return rows;
}
export type Sample = {
  role: string;
  mode: string;
  rows: Record<string, unknown>[];
  instructions: Record<string, number> | null;
};
export function assess(samples: Sample[], cases: string[], gated: string[]) {
  assert.equal(samples.length, 24, "twelve allocation and twelve instruction ABBA executions");
  for (const mode of ["allocations", "instructions"]) {
    const modeRows = samples.filter((sample) => sample.mode === mode);
    assert.deepEqual(
      modeRows.map((sample) => sample.role),
      Array.from({ length: 3 }, () => ["base", "candidate", "candidate", "base"]).flat(),
    );
    for (const [index, name] of cases.entries()) {
      const base = modeRows.filter((sample) => sample.role === "base");
      const candidate = modeRows.filter((sample) => sample.role === "candidate");
      for (const sample of modeRows) {
        const row = sample.rows[index]!;
        assert.equal(row.case, name);
        assert.deepEqual(row.input, base[0]!.rows[index]!.input);
        assert.deepEqual(row.wholePacket, base[0]!.rows[index]!.wholePacket);
      }
      if (mode === "allocations") {
        const old = object(base[0]!.rows[index]!.metrics),
          next = object(candidate[0]!.rows[index]!.metrics);
        for (const sample of base)
          assert.deepEqual(sample.rows[index]!.metrics, old, `unstable base allocation ${name}`);
        for (const sample of candidate)
          assert.deepEqual(
            sample.rows[index]!.metrics,
            next,
            `unstable candidate allocation ${name}`,
          );
        for (const field of gated) {
          assert(typeof old[field] === "number" && typeof next[field] === "number");
          assert(
            next[field] <= old[field],
            `allocation regression ${name}/${field}: ${old[field]} -> ${next[field]}`,
          );
        }
      } else {
        const id = `versioned-lint-workspace-edit.${name}`;
        const old = base[0]!.instructions?.[id],
          next = candidate[0]!.instructions?.[id];
        assert(
          Number.isSafeInteger(old) &&
            Number(old) > 0 &&
            Number.isSafeInteger(next) &&
            Number(next) > 0,
        );
        for (const sample of base)
          assert.equal(sample.instructions?.[id], old, `unstable same-binary base Ir ${name}`);
        for (const sample of candidate)
          assert.equal(
            sample.instructions?.[id],
            next,
            `unstable same-binary candidate Ir ${name}`,
          );
        assert(Number(next) <= Number(old), `instruction regression ${name}: ${old} -> ${next}`);
      }
    }
  }
}
