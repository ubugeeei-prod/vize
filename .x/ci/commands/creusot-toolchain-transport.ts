// Required same-run transport. Cache contents never substitute for these bytes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  linkSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import {
  captureCommand,
  type CaptureOptions,
  type CapturedCommand,
} from "./creusot-metadata-capture.ts";

export const ARCHIVE_NAME = "toolchain-closure.nar.gz";
const STORE_PATH = /^\/nix\/store\/[0123456789abcdfghijklmnpqrsvwxyz]{32}-[A-Za-z0-9+._?=-]+$/;
const HEX64 = /^[a-f0-9]{64}$/;
export interface Transport {
  format: "nix-store-export-gzip";
  file: typeof ARCHIVE_NAME;
  archiveSha256: string;
  archiveBytes: number;
  narSha256: string;
  narBytes: number;
}
export type BinaryCommand = (
  args: readonly string[],
  directory: string,
  options?: CaptureOptions,
) => CapturedCommand;
function record(value: unknown): Record<string, unknown> {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "transport object required",
  );
  return Object.fromEntries(Object.entries(value));
}
function positive(value: unknown): number {
  assert(
    typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    "positive transport byte count required",
  );
  return value;
}
function sha(value: unknown): string {
  assert(
    typeof value === "string" && HEX64.test(value) && value.length === 64,
    "transport SHA256 required",
  );
  return value;
}
export function parseTransport(value: unknown): Transport {
  const row = record(value);
  assert.deepEqual(
    Object.keys(row).sort(),
    ["format", "file", "archiveSha256", "archiveBytes", "narSha256", "narBytes"].sort(),
  );
  assert.equal(row.format, "nix-store-export-gzip");
  assert.equal(row.file, ARCHIVE_NAME);
  return {
    format: "nix-store-export-gzip",
    file: ARCHIVE_NAME,
    archiveSha256: sha(row.archiveSha256),
    archiveBytes: positive(row.archiveBytes),
    narSha256: sha(row.narSha256),
    narBytes: positive(row.narBytes),
  };
}
function directory(path: string): void {
  assert(
    isAbsolute(path) && realpathSync(path) === path && lstatSync(path).isDirectory(),
    "canonical transport directory required",
  );
}
function regularFile(path: string): number {
  assert(isAbsolute(path) && realpathSync(path) === path, "canonical transport file required");
  const stat = lstatSync(path);
  assert(stat.isFile() && !stat.isSymbolicLink(), "regular transport file required");
  return positive(stat.size);
}
function inventory(paths: readonly string[]): void {
  assert(paths.length > 0 && paths.every((path) => STORE_PATH.test(path) && !/[\r\n]/.test(path)));
  assert.deepEqual(
    paths,
    [...new Set(paths)].sort(),
    "complete sorted unique transport inventory required",
  );
}
async function fileHash(path: string): Promise<{ sha256: string; bytes: number }> {
  const size = regularFile(path),
    hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    assert(Buffer.isBuffer(chunk));
    bytes += chunk.length;
    assert(bytes <= size);
    hash.update(chunk);
  }
  assert.equal(bytes, size);
  return { sha256: hash.digest("hex"), bytes };
}
export async function exportTransport(
  paths: readonly string[],
  artifact: string,
  metadata: string,
  binary: BinaryCommand = captureCommand,
): Promise<Transport> {
  inventory(paths);
  directory(artifact);
  directory(metadata);
  const working = mkdtempSync(join(metadata, "export-"));
  const nar = join(working, "closure.nar"),
    compressed = join(working, ARCHIVE_NAME);
  // Direct FDs preserve the binary export and termination without a memory buffer.
  const captured = binary(["nix-store", "--export", ...paths], metadata, { outputPath: nar });
  assert.equal(captured.stdout, nar);
  const raw = await fileHash(nar);
  await pipeline(
    createReadStream(nar),
    createGzip({ level: 1 }),
    createWriteStream(compressed, { flags: "wx", mode: 0o600 }),
  );
  const archive = await fileHash(compressed);
  // Exclusive hard link: no overwrite or partial archive can become authoritative.
  linkSync(compressed, join(artifact, ARCHIVE_NAME));
  const result = parseTransport({
    format: "nix-store-export-gzip",
    file: ARCHIVE_NAME,
    archiveSha256: archive.sha256,
    archiveBytes: archive.bytes,
    narSha256: raw.sha256,
    narBytes: raw.bytes,
  });
  rmSync(working, { recursive: true });
  return result;
}
export async function importTransport(
  value: unknown,
  paths: readonly string[],
  artifact: string,
  metadata: string,
  binary: BinaryCommand = captureCommand,
): Promise<void> {
  const expected = parseTransport(value);
  inventory(paths);
  directory(artifact);
  directory(metadata);
  const archive = join(artifact, expected.file);
  assert.equal(regularFile(archive), expected.archiveBytes, "truncated transport archive");
  const working = mkdtempSync(join(metadata, "import-")),
    nar = join(working, "closure.nar");
  const hash = createHash("sha256");
  const archiveHash = createHash("sha256");
  let bytes = 0;
  let archiveBytes = 0;
  async function* measuredArchive(source: AsyncIterable<unknown>) {
    for await (const chunk of source) {
      assert(Buffer.isBuffer(chunk));
      archiveBytes += chunk.length;
      assert(archiveBytes <= expected.archiveBytes, "transport archive exceeds sealed size");
      archiveHash.update(chunk);
      yield chunk;
    }
  }
  async function* measured(source: AsyncIterable<unknown>) {
    for await (const chunk of source) {
      assert(Buffer.isBuffer(chunk));
      bytes += chunk.length;
      assert(bytes <= expected.narBytes, "transport expansion exceeds sealed NAR size");
      hash.update(chunk);
      yield chunk;
    }
  }
  await pipeline(
    createReadStream(archive),
    measuredArchive,
    createGunzip(),
    measured,
    createWriteStream(nar, { flags: "wx", mode: 0o600 }),
  );
  assert.equal(archiveBytes, expected.archiveBytes, "truncated transport archive");
  assert.equal(
    archiveHash.digest("hex"),
    expected.archiveSha256,
    "transport archive digest changed",
  );
  assert.equal(bytes, expected.narBytes, "truncated exported NAR");
  assert.equal(hash.digest("hex"), expected.narSha256, "exported NAR digest changed");
  // No store mutation occurs before both sealed stream digests and sizes pass.
  const captured = binary(["nix-store", "--import"], metadata, { inputPath: nar });
  const imported = readFileSync(captured.stdout, "utf8").trim().split("\n").sort();
  inventory(imported);
  assert.deepEqual(imported, paths, "imported store paths differ from the sealed closure");
  rmSync(working, { recursive: true });
}
