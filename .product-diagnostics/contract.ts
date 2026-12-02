import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const sha = (bytes: string | Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
export function utf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
export function compilerInputs(
  env: NodeJS.ProcessEnv,
): Array<{ name: string; value: string | null }> {
  const known = [
    "RUSTC",
    "RUSTC_WRAPPER",
    "RUSTC_WORKSPACE_WRAPPER",
    "RUSTC_BOOTSTRAP",
    "RUSTFLAGS",
    "CARGO_ENCODED_RUSTFLAGS",
    "CARGO_BUILD_RUSTC",
    "CARGO_BUILD_RUSTC_WRAPPER",
    "CARGO_BUILD_RUSTFLAGS",
    "CARGO_BUILD_TARGET",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS",
    "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER",
  ];
  const keys = new Set([
    ...known,
    ...Object.keys(env).filter((key) =>
      /^(?:RUSTC(?:_|$)|RUSTFLAGS$|CARGO_ENCODED_RUSTFLAGS$|CARGO_BUILD_(?:RUSTC|RUSTFLAGS|TARGET|LINKER)|CARGO_TARGET_.+_(?:RUSTFLAGS|LINKER)$|CARGO_PROFILE_)/u.test(
        key,
      ),
    ),
  ]);
  return [...keys].sort().map((name) => ({ name, value: env[name] ?? null }));
}
export function noCompilerOverrides(inputs: ReturnType<typeof compilerInputs>): void {
  for (const input of inputs)
    assert.equal(input.value, null, `ordinary compiler recipe override refused: ${input.name}`);
}
export function object(value: unknown): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
}
export interface Image {
  path: string;
  sha256: string;
}
export interface Source {
  source: string;
  tree: string;
  files: Image[];
}
export interface Law {
  name: string;
  source: string;
  ignored: boolean;
  realPackets?: true;
}
export interface Target {
  package: string;
  target: string;
  selector: string[];
  requiredFeatures: string[];
  laws: Law[];
}
export interface Fx4 extends Source {
  schema: 1;
  rust: "1.100.0";
  profile: "ci";
  runtime: { version: string; sha256: string };
  targets: Target[];
  total: 29;
}
export function parseFx4(value: unknown): Fx4 {
  object(value);
  assert.equal(value.schema, 1);
  assert.equal(value.rust, "1.100.0");
  assert.equal(value.profile, "ci");
  assert.equal(value.total, 29);
  assert.equal(value.source, "1eeb313a6b27731e9b87a6e3958808070370bb8a");
  assert.equal(value.tree, "6468224e027447bdad47f9434381b78331230308");
  assert(Array.isArray(value.targets) && value.targets.length === 3);
  let count = 0,
    ignored = 0;
  const names = new Set<string>();
  for (const target of value.targets) {
    object(target);
    assert(Array.isArray(target.laws));
    assert(Array.isArray(target.selector));
    assert(Array.isArray(target.requiredFeatures));
    for (const law of target.laws) {
      object(law);
      assert.equal(typeof law.name, "string");
      assert.equal(typeof law.source, "string");
      assert.equal(typeof law.ignored, "boolean");
      assert(!names.has(law.name as string));
      names.add(law.name as string);
      count++;
      if (law.ignored) ignored++;
    }
  }
  assert.equal(count, 29);
  assert.equal(ignored, 1);
  assert(Array.isArray(value.files) && value.files.length > 4);
  for (const file of value.files) {
    object(file);
    assert.equal(typeof file.path, "string");
    assert.match(String(file.sha256), /^[a-f0-9]{64}$/u);
  }
  object(value.runtime);
  assert.equal(value.runtime.version, "Version 7.0.2");
  assert.match(String(value.runtime.sha256), /^[a-f0-9]{64}$/u);
  return value as unknown as Fx4;
}
export function cargoRows(text: string): Record<string, unknown>[] {
  const rows = text
    .split(/\r?\n/u)
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const value: unknown = JSON.parse(line);
      object(value);
      assert(
        [
          "compiler-artifact",
          "compiler-message",
          "build-script-executed",
          "build-finished",
        ].includes(String(value.reason)),
      );
      return value;
    });
  const finish = rows.filter((row) => row.reason === "build-finished");
  assert.equal(finish.length, 1);
  assert.equal(finish[0]!.success, true);
  assert.equal(rows.at(-1)?.reason, "build-finished");
  return rows;
}
export function actualArtifact(
  rows: Record<string, unknown>[],
  target: string,
  test: boolean,
  profile: "ci" | "ci-opt" | "release",
  requiredFeatures: string[],
): Record<string, unknown> & { executable: string } {
  const matches = rows.filter((row) => {
    if (row.reason !== "compiler-artifact" || typeof row.executable !== "string") return false;
    object(row.target);
    return row.target.name === target;
  });
  assert.equal(matches.length, 1);
  const result = matches[0]!;
  object(result.target);
  object(result.profile);
  assert.equal(result.fresh, false);
  assert.equal(result.profile.test, test);
  assert.equal(result.profile.debug_assertions, profile === "ci");
  assert.equal(result.profile.debuginfo, 0);
  assert.equal(result.profile.opt_level, profile === "ci" ? "0" : "3");
  assert(Array.isArray(result.target.kind));
  assert(
    (result.target.kind as unknown[]).includes(
      test ? (target === "integration" ? "test" : "lib") : "bin",
    ),
  );
  assert(Array.isArray(result.features));
  for (const feature of requiredFeatures) assert(result.features.includes(feature));
  assert(
    !(result.features as string[]).some((feature) => /profiling|^experimental-/u.test(feature)),
  );
  return result as Record<string, unknown> & { executable: string };
}
export function oneLaw(stdout: string, name: string): void {
  const lines = stdout.split(/\r?\n/u);
  assert.equal(lines.filter((line) => line === `test ${name} ... ok`).length, 1);
  const summary = lines.filter((line) => line.startsWith("test result:"));
  assert.equal(summary.length, 1);
  assert.match(
    summary[0]!,
    /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in /u,
  );
}
export function realPackets(stderr: string): void {
  const markers = stderr
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("whole real-tsgo packet newline="));
  const expected = ["\\n", "\\r", "\\r\\n"].flatMap((newline) =>
    [
      [0, 7],
      [1, 8],
      [2, 1],
    ].map(
      ([blank, version]) =>
        `whole real-tsgo packet newline="${newline}",blank_lines=${blank},version=${version}: [`,
    ),
  );
  assert.deepEqual(markers, expected);
  // The exact source-bound law ends with assert_eq!((positive_packets, negative_packets), (9, 18)).
  // All18 negative arrays must be empty to reach its actual one-pass summary.
}
export function textSection(bytes: Buffer): { address: bigint; bytes: Buffer } {
  assert.equal(bytes.subarray(0, 6).toString("hex"), "7f454c460201");
  assert.equal(bytes.readUInt16LE(18), 62);
  const offset = Number(bytes.readBigUInt64LE(40)),
    size = bytes.readUInt16LE(58),
    count = bytes.readUInt16LE(60),
    namesIndex = bytes.readUInt16LE(62);
  assert.equal(size, 64);
  assert(count > 0 && namesIndex < count);
  assert(offset + size * count <= bytes.length);
  const namesHeader = offset + size * namesIndex,
    namesOffset = Number(bytes.readBigUInt64LE(namesHeader + 24)),
    namesLength = Number(bytes.readBigUInt64LE(namesHeader + 32));
  assert(namesOffset + namesLength <= bytes.length);
  const names = bytes.subarray(namesOffset, namesOffset + namesLength);
  const matches = [];
  for (let i = 0; i < count; i++) {
    const header = offset + i * size,
      name = bytes.readUInt32LE(header);
    assert(name < names.length);
    const end = names.indexOf(0, name);
    assert(end >= name);
    if (names.subarray(name, end).toString() !== ".text") continue;
    const start = Number(bytes.readBigUInt64LE(header + 24)),
      length = Number(bytes.readBigUInt64LE(header + 32));
    assert(start + length <= bytes.length);
    matches.push({
      address: bytes.readBigUInt64LE(header + 16),
      bytes: bytes.subarray(start, start + length),
    });
  }
  assert.equal(matches.length, 1);
  assert(matches[0]!.bytes.length > 0);
  return matches[0]!;
}
export function sameText(normal: Buffer, symbolized: Buffer): void {
  const left = textSection(normal),
    right = textSection(symbolized);
  assert.equal(right.address, left.address);
  assert.deepEqual(right.bytes, left.bytes);
}
