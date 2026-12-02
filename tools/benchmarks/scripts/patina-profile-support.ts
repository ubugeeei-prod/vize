import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export interface JsonObject { [key: string]: JsonValue }

export interface CommandResult {
  stdout: string;
  stderr: string;
  status: number | null;
}

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export interface CargoArtifact {
  target: { name: string; kind: string[] };
  executable: string | null;
  features: string[];
  profile: JsonObject;
}

export interface BuildReceipt {
  revision: string;
  binary: string;
  sha256: string;
  argv: string[];
  features: string[];
  profile: JsonObject;
  unitControls?: BuildReceipt;
  normalLibraryProfile?: JsonObject;
  normalLibraryFeatures?: string[];
}

export interface HtmlPerFile {
  path: string;
  iterations: number;
  samplesNs: number[];
}

export interface HtmlMeasurement {
  files: number;
  iterations: number;
  samplesNs: number[];
  packets: JsonValue[];
  perFile: HtmlPerFile[];
}

export function requiredEnv(name: string): string {
  const value = process.env[name];
  assert(value !== undefined, `missing environment variable ${name}`);
  return value;
}

export function run(argv: readonly string[], options: CommandOptions = {}): CommandResult {
  const executable = argv[0];
  assert(executable, "empty command");
  const child = spawnSync(executable, argv.slice(1), {
    ...options,
    encoding: "utf8",
    // Cargo JSON, disassembly, and captured test output are retained in full.
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  return { stdout: child.stdout, stderr: child.stderr, status: child.status };
}

export function checked(argv: readonly string[], options: CommandOptions = {}): string {
  const child = run(argv, options);
  assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
  return child.stdout;
}

export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export function readText(path: string): string {
  // Python's UTF-8 decoding preserves a leading BOM and rejects invalid bytes.
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

export function decodeTrackedFiles(data: Uint8Array): string[] {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data).split("\0");
}

export function trackedFiles(cwd: string): string[] {
  const child = spawnSync("git", ["ls-files", "-z"], { cwd, maxBuffer: 1024 * 1024 * 1024 });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, child.stderr.toString("utf8").slice(-8000));
  return decodeTrackedFiles(child.stdout);
}

export function writeJson(path: string, value: unknown, pretty = false): void {
  writeFileSync(path, JSON.stringify(value, null, pretty ? 2 : undefined));
}

export function jsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    assert(Number.isFinite(value), "non-finite JSON number");
    return value;
  }
  if (Array.isArray(value)) return value.map((item: unknown) => jsonValue(item));
  assert(typeof value === "object", "expected JSON value");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonValue(item)]));
}

export function parseJson(text: string): JsonValue {
  const value: unknown = JSON.parse(text);
  return jsonValue(value);
}

export function readJson(path: string): JsonValue {
  return parseJson(readText(path));
}

export function object(value: JsonValue | undefined): JsonObject {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), "expected JSON object");
  return value;
}

export function array(value: JsonValue | undefined): JsonValue[] {
  assert(Array.isArray(value), "expected JSON array");
  return value;
}

export function string(value: JsonValue | undefined): string {
  assert(typeof value === "string", "expected JSON string");
  return value;
}

export function number(value: JsonValue | undefined): number {
  assert(typeof value === "number" && Number.isFinite(value), "expected finite JSON number");
  return value;
}

export function positiveNumber(value: JsonValue | undefined): number {
  const result = number(value);
  assert(result > 0, "expected positive JSON number");
  return result;
}

export function median(values: readonly number[]): number {
  assert(values.length > 0, "median requires samples");
  assert(values.every(Number.isFinite), "median requires finite samples");
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  assert(upper !== undefined);
  if (sorted.length % 2 !== 0) return upper;
  const lower = sorted[middle - 1];
  assert(lower !== undefined);
  return (lower + upper) / 2;
}

export function pairedRatios(base: readonly number[], head: readonly number[]): number[] {
  assert.equal(base.length, head.length, "paired sample count drift");
  return base.map((value, index) => {
    const other = head[index];
    assert(other !== undefined && Number.isFinite(other) && other > 0 && Number.isFinite(value) && value > 0);
    return other / value;
  });
}

export function cargoArtifacts(stdout: string): CargoArtifact[] {
  return stdout.split(/\r?\n/).filter(Boolean).flatMap((line) => {
    const item = object(parseJson(line));
    if (item.reason !== "compiler-artifact") return [];
    const target = object(item.target);
    const executable = item.executable;
    assert(executable === null || typeof executable === "string");
    return [{
      target: { name: string(target.name), kind: array(target.kind).map(string) },
      executable,
      features: array(item.features).map(string),
      profile: object(item.profile),
    }];
  });
}

export function executableArtifact(artifacts: readonly CargoArtifact[], name: string): CargoArtifact & { executable: string } {
  const built = artifacts.filter((item) => item.target.name === name && item.executable);
  assert.equal(built.length, 1, `expected exactly one executable artifact for ${name}`);
  const artifact = built[0];
  assert(artifact && typeof artifact.executable === "string");
  return { ...artifact, executable: artifact.executable };
}

export function copyExecutable(source: string, destination: string): void {
  copyFileSync(source, destination);
  const metadata = statSync(source);
  chmodSync(destination, metadata.mode);
  utimesSync(destination, metadata.atime, metadata.mtime);
}

export function checkoutClean(source: string, revision: string): void {
  checked(["git", "checkout", "--detach", "--force", revision], { cwd: source });
  checked(["git", "clean", "-ffd"], { cwd: source });
  assert.equal(checked(["git", "status", "--porcelain"], { cwd: source }), "");
}

export function htmlMeasurement(path: string): HtmlMeasurement {
  const value = object(readJson(path));
  const files = number(value.files);
  assert(Number.isInteger(files) && files > 0, "empty HTML measurement");
  const iterations = positiveNumber(value.iterations);
  assert(Number.isInteger(iterations), "non-integer HTML iteration count");
  const samplesNs = array(value.samplesNs).map(positiveNumber);
  assert.equal(samplesNs.length, 9, "HTML observer sample count drift");
  const packets = array(value.packets).map((entry) => {
    const packet = object(entry);
    string(packet.path);
    string(packet.source);
    string(packet.packet);
    return packet;
  });
  assert.equal(packets.length, files, "HTML packet count drift");
  const perFile = array(value.perFile).map((entry) => {
    const file = object(entry);
    const samples = array(file.samplesNs).map(positiveNumber);
    assert.equal(samples.length, 3, "per-file HTML observer sample count drift");
    const repeats = positiveNumber(file.iterations);
    assert(Number.isInteger(repeats), "non-integer per-file HTML iteration count");
    return { path: string(file.path), iterations: repeats, samplesNs: samples };
  });
  assert(perFile.length === 0 || perFile.length === files, "per-file HTML measurement count drift");
  return {
    files,
    iterations, samplesNs, packets, perFile,
  };
}

export function utf8Input(data: Buffer, path: string): { text: string } | { decodeError: string } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data) };
  } catch (error: unknown) {
    assert(error instanceof TypeError, "unexpected UTF-8 decoding failure");
    assert.equal(path, "tests/_fixtures/differential/lint/oxlint-original-html-operation-7903/InvalidUtf8.html", path);
    // Keep the frozen host-operation fixture's original Python decode receipt.
    // A changed rejection shape fails rather than silently changing its evidence.
    const position = data.indexOf(0xff);
    assert(position >= 0, "frozen invalid-UTF8 fixture no longer contains its rejected byte");
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    decoder.decode(data.subarray(0, position));
    decoder.decode(data.subarray(position + 1));
    return { decodeError: `'utf-8' codec can't decode byte 0xff in position ${position}: invalid start byte` };
  }
}

export function firstAllowedCpu(status: string): number {
  const match = /^Cpus_allowed_list:\s*([0-9]+(?:-[0-9]+)?(?:,[0-9]+(?:-[0-9]+)?)*)\s*$/m.exec(status);
  assert(match, "missing or invalid Linux Cpus_allowed_list");
  const allowed = match[1];
  assert(allowed !== undefined);
  const first = allowed.split(",")[0]?.split("-")[0];
  assert(first !== undefined);
  const cpu = Number(first);
  assert(Number.isSafeInteger(cpu) && cpu >= 0, "invalid first allowed CPU");
  let previousEnd = -1;
  for (const range of allowed.split(",")) {
    const [startText, endText] = range.split("-");
    const start = Number(startText);
    const end = endText === undefined ? start : Number(endText);
    assert(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > previousEnd && start <= end, "invalid or unordered allowed CPU range");
    previousEnd = end;
  }
  return cpu;
}

export function standaloneSlotSource(): string {
  return "<main>" + Array.from({ length: 24 }, (_, index) =>
    `<slot name="named${index}" :value="item">Fallback ${index}</slot>` +
    `<slot :name="key${index}" v-bind="entry">{{ value${index} }}</slot>` +
    '<div v-pre><slot name="literal">{{ raw }}</slot></div>' +
    '<template #default="scope"><slot :value="scope.value"></slot></template>',
  ).join("") + "</main>";
}
