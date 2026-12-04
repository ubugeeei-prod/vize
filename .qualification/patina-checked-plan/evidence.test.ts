import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { assess, instructionDumps, observations, selectBinary, type Sample } from "./evidence.ts";

const metric = {
  calls: 3,
  reallocations: 1,
  requestedBytes: 771,
  releasedBytes: 257,
  liveDeltaBytes: 514,
  peakBytesOverStart: 514,
};
const names = Array.from({ length: 14 }, (_, i) => `case-${i}`);
const admission = {
  kind: "CountingAllocator<ProfilingAllocator<System>>",
  actualHooksVerified: true,
  productionAllocatorLatencyClaim: false,
  empty: {
    calls: 0,
    reallocations: 0,
    requestedBytes: 0,
    releasedBytes: 0,
    liveDeltaBytes: 0,
    peakBytesOverStart: 0,
  },
  positive: {
    calls: 1,
    reallocations: 0,
    requestedBytes: 257,
    releasedBytes: 0,
    liveDeltaBytes: 257,
    peakBytesOverStart: 257,
  },
  reallocated: {
    calls: 2,
    reallocations: 1,
    requestedBytes: 771,
    releasedBytes: 257,
    liveDeltaBytes: 514,
    peakBytesOverStart: 514,
  },
  released: {
    calls: 1,
    reallocations: 0,
    requestedBytes: 257,
    releasedBytes: 257,
    liveDeltaBytes: 0,
    peakBytesOverStart: 257,
  },
};
const row = (name: string) => ({
  case: name,
  input: {
    sourceSha256: "a".repeat(64),
    suppliedBodySha256: "b".repeat(64),
    editsSha256: "c".repeat(64),
    editCount: 1,
  },
  wholePacket: { documentChanges: [] },
  mode: "allocations",
  metrics: { ...metric },
  qualified: false,
});
function samples(): Sample[] {
  return ["allocations", "instructions"].flatMap((mode) =>
    Array.from({ length: 3 }, () => ["base", "candidate", "candidate", "base"])
      .flat()
      .map((role) => ({
        role,
        mode,
        rows: names.map((name) => ({
          ...row(name),
          mode,
          metrics: mode === "allocations" ? { ...metric } : null,
        })),
        instructions:
          mode === "instructions"
            ? Object.fromEntries(
                names.map((name) => [`versioned-lint-workspace-edit.${name}`, 100]),
              )
            : null,
      })),
  );
}
test("fixed complete ABBA packets and per-binary stable counters pass", () => {
  assess(samples(), names, [
    "calls",
    "reallocations",
    "requestedBytes",
    "liveDeltaBytes",
    "peakBytesOverStart",
  ]);
});
test("a single-case regression cannot be pooled away by other improvements", () => {
  const s = samples();
  s[1]!.rows[0]!.metrics = { ...metric, calls: 4 };
  s[2]!.rows[0]!.metrics = { ...metric, calls: 4 };
  assert.throws(() => assess(s, names, ["calls"]), /unstable|regression/);
});
test("unstable same-binary instructions and favorable missing runs refuse", () => {
  const s = samples();
  s[12]!.instructions![`versioned-lint-workspace-edit.${names[0]}`] = 101;
  assert.throws(() => assess(s, names, ["calls"]), /unstable/);
  assert.throws(() => assess(samples().slice(1), names, ["calls"]), /twenty|twelve/i);
});
test("foreign input or changed whole envelope cannot claim counter parity", () => {
  const a = samples();
  a[1]!.rows[0]!.input = { sourceSha256: "wrong" };
  assert.throws(() => assess(a, names, ["calls"]));
  const b = samples();
  b[1]!.rows[0]!.wholePacket = { changes: {} };
  assert.throws(() => assess(b, names, ["calls"]));
});
test("all fixed observations and real allocator admission are mandatory", () => {
  const format = (rows: unknown[], allocator: unknown = admission) =>
    [
      `VIZE_CHECKED_PLAN_ALLOCATOR ${JSON.stringify(allocator)}`,
      ...rows.map((x) => `VIZE_CHECKED_PLAN_OBSERVATION ${JSON.stringify(x)}`),
    ].join("\n");
  assert.equal(observations(format(names.map(row)), "allocations", names).length, 14);
  assert.throws(() => observations(format(names.slice(1).map(row)), "allocations", names));
  assert.throws(() =>
    observations(
      format(names.map(row), { ...admission, actualHooksVerified: false }),
      "allocations",
      names,
    ),
  );
  assert.throws(() =>
    observations(
      format(names.map(row), { ...admission, reallocated: admission.empty }),
      "allocations",
      names,
    ),
  );
});
test("real instruction-positive requires named positive Ir and rejects leaked termination costs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "checked-plan-dumps-"));
  const id = "versioned-lint-workspace-edit.instruction-positive";
  const dump = (trigger: string, total: number) =>
    `version: 1\nevents: Ir\ndesc: Trigger: ${trigger}\ntotals: ${total}\n`;
  const stderr = `VIZE_INSTRUCTION_BENCH ${JSON.stringify({ bench_id: id, fixture: "probe.rs", window: "positive" })}`;
  try {
    fs.writeFileSync(path.join(dir, "callgrind.1"), dump(`Client Request: ${id}`, 12));
    assert.deepEqual(instructionDumps(dir, stderr, [id]), { [id]: 12 });
    fs.writeFileSync(path.join(dir, "callgrind"), dump("Program termination", 1));
    assert.throws(() => instructionDumps(dir, stderr, [id]), /leaked/);
    fs.unlinkSync(path.join(dir, "callgrind"));
    fs.writeFileSync(path.join(dir, "callgrind.1"), dump(`Client Request: ${id}`, 0));
    assert.throws(() => instructionDumps(dir, stderr, [id]));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("Cargo selects the fresh actual lib-test ELF and rejects duplicates/profile substitution", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "checked-plan-cargo-"))),
    source = path.join(root, "source"),
    target = path.join(root, "target");
  const file = path.join(target, "ci-opt/build/vize_maestro/1234abcd/out/vize_maestro-1234abcd");
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, "Cargo.toml"), '[workspace.package]\nversion = "0.1.0"\n');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from([0x7f, 0x45, 0x4c, 0x46]), { mode: 0o755 });
  const entry = {
    reason: "compiler-artifact",
    fresh: false,
    package_id: "path+" + pathToFileURL(path.join(source, "crates/vize_maestro")).href + "#0.1.0",
    target: {
      name: "vize_maestro",
      kind: ["lib"],
      src_path: path.join(source, "crates/vize_maestro/src/lib.rs"),
    },
    profile: { test: true, opt_level: "3", debug_assertions: false, overflow_checks: false },
    features: ["default", "glyph", "micro-profiling", "native", "retained-program"],
    executable: file,
    filenames: [file],
  };
  const stream = (...entries: unknown[]) =>
    [...entries, { reason: "build-finished", success: true }]
      .map((value) => JSON.stringify(value))
      .join("\n");
  try {
    assert.equal(selectBinary(stream(entry), source, target).executable, file);
    assert.throws(() => selectBinary(stream(entry, entry), source, target));
    assert.throws(() => selectBinary(stream({ ...entry, fresh: true }), source, target));
    assert.throws(() =>
      selectBinary(
        stream({
          ...entry,
          package_id: entry.package_id.replace("#0.1.0", "#foreign@0.1.0"),
        }),
        source,
        target,
      ),
    );
    assert.throws(() =>
      selectBinary(
        stream({ ...entry, profile: { ...entry.profile, test: false } }),
        source,
        target,
      ),
    );
    assert.throws(() => selectBinary("not JSON\n" + stream(entry), source, target));
    const diagnostic = {
      reason: "compiler-message",
      package_id: entry.package_id,
      target: entry.target,
      message: { level: "warning", rendered: null, spans: [], children: [] },
    };
    const script = {
      reason: "build-script-executed",
      package_id: entry.package_id,
      linked_libs: [],
      linked_paths: [],
      cfgs: [],
      env: [["NAME", "value"]],
      out_dir: "/tmp/build",
    };
    const dependency = { ...entry, target: { ...entry.target, name: "other" }, executable: null };
    assert.equal(
      selectBinary(stream(diagnostic, script, dependency, entry), source, target).executable,
      file,
    );
    for (const extra of [
      {},
      { reason: "unknown" },
      { ...dependency, profile: {} },
      { ...script, env: [42] },
      { ...diagnostic, message: null },
    ])
      assert.throws(
        () => selectBinary(stream(extra, entry), source, target),
        "malformed nonselected messages stay fatal",
      );
    assert.throws(
      () => selectBinary(JSON.stringify(entry), source, target),
      "unfinished build must reject",
    );
    assert.throws(() =>
      selectBinary(stream(entry, { reason: "build-finished", success: false }), source, target),
    );
    const foreign = path.join(root, "foreign/vize_maestro-1234abcd");
    fs.mkdirSync(path.dirname(foreign), { recursive: true });
    fs.copyFileSync(file, foreign);
    fs.chmodSync(foreign, 0o755);
    assert.throws(
      () =>
        selectBinary(
          stream({ ...entry, executable: foreign, filenames: [foreign] }),
          source,
          target,
        ),
      /foreign/,
    );
    const alias = path.join(target, "ci-opt/vize_maestro-1234abcd");
    fs.symlinkSync(foreign, alias);
    assert.throws(() =>
      selectBinary(stream({ ...entry, executable: alias, filenames: [alias] }), source, target),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
