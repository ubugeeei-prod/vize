import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ids, fixturePaths, originalFixtureHashes } from "./protocol.ts";
import {
  packets,
  samePackets,
  noAllocationRegression,
  instructionDumpInventory,
  json,
  sha,
} from "./evidence.ts";
function rows() {
  return ids.map((id, index) => ({
    id,
    source: readFileSync(
      new URL(
        index < 4
          ? "../../../" + fixturePaths[index]
          : "./fixtures/" + (index === 4 ? "unquoted-eight.txt" : "quoted-eight.txt"),
        import.meta.url,
      ),
      "utf8",
    ),
    output:
      index < 4
        ? "complete baseline output\n"
        : readFileSync(
            new URL(
              "./fixtures/" +
                (index === 4 ? "unquoted-eight.expected.txt" : "quoted-eight.expected.txt"),
              import.meta.url,
            ),
            "utf8",
          ),
    changed: id.startsWith("formatter_sfc_") ? true : null,
    allocationCalls: 10,
    peakBytes: 500,
    retainedBytes: 200,
  }));
}
function raw(value: unknown[]) {
  return Buffer.from(value.map((x) => JSON.stringify(x)).join("\n") + "\n");
}
test("all six full packets preserve source, whitespace and complete outputs", () => {
  const r = packets(raw(rows()), "allocations");
  samePackets(r, r);
  noAllocationRegression(r, r);
});
test("missing duplicate or reordered cases refuse", () => {
  const r = rows();
  assert.throws(() => packets(raw(r.slice(1)), "allocations"));
  assert.throws(() => packets(raw([r[0], r[0], ...r.slice(2)]), "allocations"));
  assert.throws(() => packets(raw([...r].reverse()), "allocations"));
});
test("invalid UTF8 and incomplete closed records refuse", () => {
  assert.throws(() => packets(Buffer.from([255]), "allocations"));
  assert.throws(() => packets(raw(rows()).subarray(0, -1), "allocations"));
  assert.throws(() => json(Buffer.from("{")));
});
test("every positive allocation component must not increase", () => {
  const a = packets(raw(rows()), "allocations");
  for (const key of ["allocationCalls", "peakBytes", "retainedBytes"] as const) {
    const b = structuredClone(a);
    b[0]![key] = 1000;
    assert.throws(() => noAllocationRegression(a, b));
  }
});
test("whole output bytes and duplicate content are compared without normalization", () => {
  const a = packets(raw(rows()), "allocations");
  const b = structuredClone(a);
  b[0]!.packet += " ";
  assert.throws(() => samePackets(a, b));
  const changed = structuredClone(a);
  changed[0]!.changed = !changed[0]!.changed;
  assert.throws(() => samePackets(a, changed));
});
test("each separately frozen new output and exact original input must match", () => {
  for (const key of ["source", "output"] as const) {
    const a = rows();
    a[4]![key] += " ";
    assert.throws(() => packets(raw(a), "allocations"));
  }
  const a = rows();
  a[5]!.output = "";
  assert.throws(() => packets(raw(a), "allocations"));
});
test("all three original fixture bodies remain byte frozen and slash cases separate", () => {
  const a = rows();
  assert.equal(a.length, 6);
  for (const [path, expected] of originalFixtureHashes)
    assert.equal(sha(readFileSync(new URL("../../../" + path, import.meta.url))), expected);
  for (const row of a.slice(4)) {
    assert.equal((row.source.match(/data-a\d=/gu) || []).length, 8);
    assert.ok(!row.source.includes("href=/"));
    assert.ok(row.source.includes("abcdefghijklmnop"));
  }
});
test("unexpected fields, null and missing/zero counts cannot qualify", () => {
  const a = rows();
  a[0]!.allocationCalls = 0;
  assert.throws(() => packets(raw(a), "allocations"));
  const b = rows();
  assert.throws(() => packets(raw([{ ...b[0], changed: null }, ...b.slice(1)]), "allocations"));
  assert.throws(() => packets(raw([{ ...b[0], hidden: true }, ...b.slice(1)]), "allocations"));
  assert.throws(() => packets(raw([null, ...b.slice(1)]), "allocations"));
});

test("every window and both exact-zero process endings must have authenticated custody", () => {
  const prefix = "callgrind-0-base";
  const dump = (pid: number, part: number, trigger: string, total: number, range = "0 - 10") =>
    `pid: ${pid}\ncmd:  ./observer\npart: ${part}\ndesc: Timerange: Basic block ${range}\ndesc: Trigger: ${trigger}\ntotals: ${total}\n`;
  const files = [
    ...ids.map((id, index) => ({
      name: `${prefix}.100.${index + 1}`,
      text: dump(100, index + 1, `Client Request: ${id}`, 100),
    })),
    { name: `${prefix}.100`, text: dump(100, 7, "Program termination", 0) },
    { name: `${prefix}.500`, text: dump(500, 1, "Program termination", 0, "0 - 0") },
  ];
  const stderr =
    "==100== Command: ./observer\n==500== Collected : 0\n==500== I   refs:      0\n" +
    "Gnuplot not found or not usable, using plotters backend\n" +
    "`gnuplot --version` failed with error message:\n\nVIZE_INSTRUCTION_BENCH {}\n";
  const check = (entries = files, errors = stderr) =>
    instructionDumpInventory(entries, prefix, errors);
  check();
  assert.throws(() => check(files.slice(0, -1)));
  assert.throws(() => check([...files, { ...files[7]!, name: `${prefix}.501` }]));
  assert.throws(() => check([...files.slice(0, -1), files[6]!]));
  for (const [index, before, after] of [
    [0, "pid: 100", "pid: 101"],
    [0, "part: 1", "part: 2"],
    [0, "cmd:  ./observer", "cmd:  ./foreign"],
    [0, `Client Request: ${ids[0]}`, `Client Request: ${ids[1]}`],
    [6, "totals: 0", "totals: 1"],
    [7, "totals: 0", "totals: 1"],
    [7, "part: 1", "part: 7"],
    [7, "Basic block 0 - 0", "Basic block 0 - 1"],
  ] as const) {
    const broken = structuredClone(files);
    broken[index]!.text = broken[index]!.text.replace(before, after);
    assert.throws(() => check(broken));
  }
  const renamed = structuredClone(files);
  renamed[7]!.name += ".1";
  assert.throws(() => check(renamed));
  assert.throws(() => check(files, stderr.replace("Collected : 0", "Collected : 1")));
  assert.throws(() => check(files, stderr.replace("==500== Collected : 0\n", "")));
  assert.throws(() => check(files, stderr + "==500== Collected : 0\n"));
  assert.throws(() => check(files, stderr + "==500== Collected : 1\n"));
  assert.throws(() => check(files, stderr + "==500== I   refs:      1\n"));
  assert.throws(() =>
    check(files, stderr.replace("==500== Collected : 0\n", "") + "==500== Collected : 0\n"),
  );
});

test("real Git authenticates the exact tracked bench and declared fixture/provider overlay order", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join, dirname } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { expectedOverlayStatus, inspectCargo } = await import("./runner.ts");
  const { overlays } = await import("./protocol.ts");
  const root = mkdtempSync(join(tmpdir(), "glyph-overlay-control-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trimEnd();
  try {
    git("init", "-q");
    writeFileSync(join(root, ".gitignore"), "node_modules/\n");
    for (const [from, to] of overlays) {
      const path = join(root, to);
      mkdirSync(dirname(path), { recursive: true });
      if (from === "formatter_instructions.rs") writeFileSync(path, "unchanged original bench\n");
    }
    git("add", ".");
    git(
      "-c",
      "user.name=Control",
      "-c",
      "user.email=control@example.invalid",
      "commit",
      "-qm",
      "baseline",
    );
    for (const [, to] of overlays)
      writeFileSync(join(root, to), "exact declared validation overlay\n");
    symlinkSync(tmpdir(), join(root, "node_modules"), "dir");
    assert.equal(git("status", "--porcelain=v1", "--untracked-files=all"), expectedOverlayStatus());
    writeFileSync(join(root, "undeclared"), "must refuse\n");
    assert.notEqual(
      git("status", "--porcelain=v1", "--untracked-files=all"),
      expectedOverlayStatus(),
    );
    const target = join(root, "target"),
      actual = join(target, "release/build/vize_glyph/012345/out/formatter_instructions-012345");
    mkdirSync(dirname(actual), { recursive: true });
    writeFileSync(actual, Buffer.from([0x7f, 69, 76, 70, 7]));
    // The generated source provenance is the frozen five-file overlay.
    for (const [from, to] of overlays)
      writeFileSync(join(root, to), readFileSync(new URL("./" + from, import.meta.url)));
    const profile = { opt_level: "3", debug_assertions: false, test: false };
    const records = [
      {
        reason: "compiler-artifact",
        package_id: "path+file://" + root + "/crates/vize_glyph#0.474.0",
        target: { name: "vize_glyph", kind: ["lib"] },
        profile,
        features: [],
        fresh: false,
      },
      {
        reason: "compiler-artifact",
        package_id: "path+file://" + root + "/tools/benchmarks/crates/davinci_harness#0.474.0",
        target: { name: "davinci_harness", kind: ["lib"] },
        profile,
        features: ["instruction-counts"],
        fresh: false,
      },
      {
        reason: "compiler-artifact",
        package_id: "path+file://" + root + "/crates/vize_glyph#0.474.0",
        manifest_path: join(root, "crates/vize_glyph/Cargo.toml"),
        target: {
          name: "formatter_instructions",
          kind: ["bench"],
          crate_types: ["bin"],
          test: false,
          src_path: join(root, "crates/vize_glyph/benches/formatter_instructions.rs"),
        },
        profile: { ...profile, test: true },
        features: [],
        fresh: false,
        filenames: [actual],
        executable: actual,
      },
      { reason: "build-finished", success: true },
    ];
    const packageId = "path+file://" + root + "/crates/vize_glyph#0.474.0";
    const good = join(root, "retained-good");
    assert.equal(inspectCargo(raw(records), target, root, good, packageId).executable, actual);
    assert.deepEqual(readFileSync(good), readFileSync(actual));
    const bad = structuredClone(records);
    bad[2]!.profile = { ...profile, opt_level: "2", test: true };
    const failed = join(root, "retained-before-refusal");
    assert.throws(() => inspectCargo(raw(bad), target, root, failed, packageId));
    assert.deepEqual(readFileSync(failed), readFileSync(actual));
    const wrong = structuredClone(records);
    wrong[2]!.filenames = [join(root, "wrong")];
    assert.throws(() =>
      inspectCargo(raw(wrong), target, root, join(root, "must-not-retain"), packageId),
    );
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "binary"), "outside");
    symlinkSync(outside, join(target, "escape"), "dir");
    const escape = structuredClone(records);
    escape[2]!.executable = join(target, "escape/binary");
    escape[2]!.filenames = [join(target, "escape/binary")];
    assert.throws(() =>
      inspectCargo(raw(escape), target, root, join(root, "must-not-escape"), packageId),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
