import assert from "node:assert/strict";
import path from "node:path";
import { completePacket } from "./packet-schema.ts";
import { shellWords } from "../scss_local_functional/rustc-owner.ts";

export const inputs = ["nested", "module", "many-rules"] as const;
export const routes = ["separate", "joined", "lower"] as const;
export const ids = inputs.flatMap((id) => routes.map((route) => `scss-default-${route}-${id}`));
export type Row = Record<string, unknown>;

export function records(bytes: Buffer, mode: string): Row[] {
  const rows = bytes
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Row);
  assert.deepEqual(rows[0], {
    event: "start",
    mode,
    allocator: "CountingAllocator<System>::system",
    rows: mode === "packet" ? 3 : 9,
  });
  assert.deepEqual(rows.at(-1), { event: "complete", mode, rows: mode === "packet" ? 3 : 9 });
  const body = rows.slice(1, -1);
  assert.equal(body.length, mode === "packet" ? 3 : 9);
  if (mode === "packet") {
    assert.deepEqual(
      body.map((row) => row.input),
      inputs,
    );
    for (const row of body) {
      assert.equal(row.event, mode);
      assert.equal(typeof row.source, "string");
      completePacket(row.packet, row.source as string);
    }
  } else {
    assert.deepEqual(
      body.map((row) => row.id),
      ids,
    );
    for (const row of body) {
      assert.equal(row.event, mode);
      if (mode === "normal") {
        assert.equal(row.warmup, 4);
        assert.equal(row.batch, 32);
        assert(Array.isArray(row.ns) && row.ns.length === 35);
        assert(row.ns.every((value) => Number.isSafeInteger(value) && value > 0));
      } else if (mode === "alloc")
        for (const key of ["calls", "peak"])
          assert(Number.isSafeInteger(row[key]) && (row[key] as number) >= 0);
    }
  }
  return body;
}

export function percentile(row: Row, index: 15 | 29): number {
  const values = row.ns as number[];
  assert.equal(values.length, 35);
  return values.slice(4).sort((a, b) => a - b)[index]!;
}

// Adapts the exact reviewed ci/256 test-owner verifier to the declared NEW
// ci-opt/thin/16 plan. Complete quoted rustc argv stays data, never shell code.
export function verifyOptimizedRustc(
  stderr: string,
  name: string,
  source: string,
  target: string,
  features: string[],
  executable: string,
  compiler: string,
): { line: string; argv: string[] } {
  const rows = stderr.split("\n").flatMap((line) => {
    const match = /^\s*Running `([\s\S]*)`$/.exec(line);
    if (!match) return [];
    const argv = shellWords(match[1]!);
    const index = argv.indexOf("--crate-name");
    return index >= 0 && argv[index + 1] === name && argv.includes("--test")
      ? [{ line, argv }]
      : [];
  });
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  const root = path.resolve(source, "../../../..");
  assert(row.argv.includes(source) || row.argv.includes(path.relative(root, source)));
  const assignments = row.argv.findIndex((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  assert.equal(
    row.argv[assignments],
    compiler,
    "actual command program is the pinned rustc, without a wrapper",
  );
  for (const key of ["CARGO_MANIFEST_DIR", "CARGO_MANIFEST_PATH"])
    assert.equal(row.argv.filter((word) => word.startsWith(key + "=")).length, 1);
  assert(row.argv.includes("CARGO_MANIFEST_DIR=" + path.dirname(path.dirname(source))));
  assert(
    row.argv.includes(
      "CARGO_MANIFEST_PATH=" + path.join(path.dirname(path.dirname(source)), "Cargo.toml"),
    ),
  );
  assert(!row.argv.some((word) => word.startsWith("-o") || word.startsWith("--output")));
  const option = (flag: string) => {
    assert.equal(row.argv.filter((word) => word === flag).length, 1);
    return row.argv[row.argv.indexOf(flag) + 1]!;
  };
  const codegen = row.argv.flatMap((word, i) =>
    word === "-C" ? [row.argv[i + 1]!] : word.startsWith("-C") ? [word.slice(2)] : [],
  );
  for (const expected of ["opt-level=3", "lto=thin", "codegen-units=16"])
    assert.deepEqual(
      codegen.filter((word) => word.startsWith(expected.split("=")[0] + "=")),
      [expected],
    );
  for (const key of ["debug-assertions", "overflow-checks"])
    assert(
      codegen
        .filter((word) => word.startsWith(key + "="))
        .every((word) => ["no", "off", "false", "0"].includes(word.slice(key.length + 1))),
    );
  assert(!codegen.some((word) => word.startsWith("debuginfo=") && word !== "debuginfo=0"));
  const suffixes = codegen.filter((word) => word.startsWith("extra-filename="));
  assert.equal(suffixes.length, 1);
  const suffix = suffixes[0]!.slice("extra-filename=".length);
  assert.match(suffix, /^-[a-f0-9]{16}$/);
  const out = option("--out-dir");
  assert(
    [
      path.join(target, "ci-opt/deps"),
      path.join(target, "ci-opt/build/vize_atelier_sfc", suffix.slice(1), "out"),
    ].includes(out),
  );
  assert.equal(executable, path.join(out, name + suffix));
  const cfg = row.argv.flatMap((word, i) =>
    word === "--cfg" ? [row.argv[i + 1]!] : word.startsWith("--cfg=") ? [word.slice(6)] : [],
  );
  assert.deepEqual(
    cfg
      .filter((word) => /^feature\s*=/.test(word))
      .map((word) => {
        const match = /^feature="([^"]+)"$/.exec(word);
        assert(match);
        return match[1]!;
      })
      .sort(),
    [...features].sort(),
  );
  return row;
}

export function plannedLabels(): string[] {
  return ["b", "h", "b-twin", "h-twin"].flatMap((role) =>
    [
      "cargo-build",
      "packet-1",
      "ir-1",
      "ir-2",
      "ir-3",
      "alloc-1",
      "alloc-2",
      "alloc-3",
      "normal-1",
      "unchanged-profile",
    ].map((phase) => `${role}-${phase}`),
  );
}
