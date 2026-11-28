import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { SPEC } from "./design.ts";

export interface Resources {
  readonly wallSeconds: number;
  readonly userSeconds: number;
  readonly systemSeconds: number;
  readonly cpuSeconds: number;
  readonly maxRssBytes: number;
}

function positive(value: number, name: string): number {
  assert.ok(Number.isFinite(value) && value > 0, `${name} must be positive and finite`);
  return value;
}

/** BSD time -l reports maximum resident set size in bytes on Darwin. */
export function parseDarwinTime(stderr: string): Resources {
  const cpu = [
    ...stderr.matchAll(
      /^\s*(\d+(?:\.\d+)?)\s+real\s+(\d+(?:\.\d+)?)\s+user\s+(\d+(?:\.\d+)?)\s+sys\s*$/gm,
    ),
  ];
  const rss = [...stderr.matchAll(/^\s*(\d+)\s+maximum resident set size\s*$/gm)];
  assert.equal(cpu.length, 1, "exactly one BSD time CPU/wall packet is required");
  assert.equal(rss.length, 1, "exactly one Darwin maximum RSS packet is required");
  const wallSeconds = positive(Number(cpu[0]?.[1]), "wall seconds");
  const userSeconds = Number(cpu[0]?.[2]);
  const systemSeconds = Number(cpu[0]?.[3]);
  assert.ok(Number.isFinite(userSeconds) && userSeconds >= 0);
  assert.ok(Number.isFinite(systemSeconds) && systemSeconds >= 0);
  const maxRssBytes = positive(Number(rss[0]?.[1]), "maximum RSS bytes");
  assert.ok(Number.isSafeInteger(maxRssBytes), "maximum RSS must be an exact byte count");
  return {
    wallSeconds,
    userSeconds,
    systemSeconds,
    cpuSeconds: positive(userSeconds + systemSeconds, "CPU seconds"),
    maxRssBytes,
  };
}

function object(value: unknown, name: string): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), name);
  return value as Record<string, unknown>;
}

/** Remove only the host's elapsed field; retain every other public packet field. */
export function normalizedReport(stdout: string): Record<string, unknown> {
  const value: unknown = JSON.parse(stdout);
  const report = object(value, "Oxlint JSON report must be an object");
  assert.equal(report.number_of_files, SPEC.input.files);
  assert.equal(report.number_of_rules, 98);
  assert.equal(report.threads_count, SPEC.input.threads);
  assert.deepEqual(report.diagnostics, []);
  assert.ok(typeof report.start_time === "number");
  assert.ok(Number.isFinite(report.start_time) && report.start_time >= 0);
  const { start_time: _elapsed, ...normalized } = report;
  return normalized;
}

export interface NativeCounter {
  readonly pid: number;
  readonly calls: number;
  readonly files: number;
  readonly rules: readonly string[];
}

export function nativeCounters(jsonl: string): readonly NativeCounter[] {
  const lines = jsonl.trim().split("\n");
  assert.ok(lines.length > 0 && lines.every((line) => line.length > 0));
  const rows = lines.map((line) => {
    const value: unknown = JSON.parse(line);
    const row = object(value, "native counter must be an object");
    assert.deepEqual(Object.keys(row).sort(), ["calls", "files", "pid", "rules"]);
    assert.ok(typeof row.pid === "number" && Number.isSafeInteger(row.pid) && row.pid > 0);
    assert.ok(typeof row.calls === "number" && Number.isSafeInteger(row.calls) && row.calls >= 0);
    assert.ok(typeof row.files === "number" && Number.isSafeInteger(row.files) && row.files >= 0);
    assert.ok(
      Array.isArray(row.rules) && row.rules.every((rule: unknown) => typeof rule === "string"),
    );
    return row as unknown as NativeCounter;
  });
  assert.equal(
    new Set(rows.map((row) => row.pid)).size,
    rows.length,
    "duplicate native process counter",
  );
  const active = rows.filter((row) => row.calls > 0);
  assert.equal(active.length, 1, "one actual plugin/native worker must perform the fixed work");
  const worker = active[0];
  assert.ok(worker);
  assert.equal(worker.calls, SPEC.input.files);
  assert.equal(worker.files, SPEC.input.files);
  assert.deepEqual(worker.rules, [JSON.stringify(SPEC.input.rules)]);
  for (const row of rows.filter((entry) => entry.calls === 0)) {
    assert.equal(row.files, 0);
    assert.deepEqual(row.rules, []);
  }
  return rows;
}

export function sha256(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function frozenSource(): string {
  const markup = `<figure class="avatar">\n${Array.from(
    { length: 16 },
    (_, index) =>
      `  <figcaption>Badge ${index} with stable text</figcaption>\n  <img src="avatar-${index}.png" alt="Badge ${index}" />`,
  ).join("\n")}\n</figure>`;
  const source = `export function Avatar() { return (\n${markup}\n); }\n`;
  assert.equal(Buffer.byteLength(source), SPEC.input.bytesPerFile);
  assert.equal(sha256(source), SPEC.input.sourceSha256);
  return source;
}

export interface FileIdentity {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export function identifyFile(filename: string): FileIdentity {
  const canonical = realpathSync(filename);
  const before = statSync(canonical);
  assert.ok(before.isFile(), "authority must be a regular file");
  const bytes = readFileSync(canonical);
  const after = statSync(canonical);
  assert.equal(after.dev, before.dev);
  assert.equal(after.ino, before.ino);
  assert.equal(after.size, before.size);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(bytes.length, before.size);
  return { path: canonical, bytes: bytes.length, sha256: sha256(bytes) };
}

export function assertFileIdentity(expected: FileIdentity): void {
  assert.deepEqual(
    identifyFile(expected.path),
    expected,
    "source/provider/image authority changed",
  );
}
