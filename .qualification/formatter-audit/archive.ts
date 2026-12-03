/** Artifact-only reader. Complete official ZIPs remain the source of raw custody.
 * This consumes original archive bytes; it never invokes a source executable. */
import assert from "node:assert/strict";
import { createHash, type Hash } from "node:crypto";
import { createReadStream, lstatSync } from "node:fs";
import { posix } from "node:path";
import { Readable } from "node:stream";
import {
  evidenceTarStream,
  type EvidenceTarMember,
} from "../../tools/benchmarks/scripts/cold-evidence-tar.ts";
import {
  readZip,
  zipEntryChunks,
  type ZipEntry,
} from "../../tools/support/compat/github/artifact-payload-zip.ts";

export const protocolBufferLimit = 32 * 1024 * 1024;
export interface FileDigest {
  bytes: number;
  sha256: string;
}
export interface ArchiveBinding extends FileDigest {
  id: number;
  name: string;
}
export interface ArchiveReadLimits {
  maxMembers: number;
  expandedBytes: number;
  deadlineMs: number;
}
type Header = Omit<EvidenceTarMember, "data">;
export const digest = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");
export function archivePath(raw: string, directory = false): string {
  const name = directory && raw.endsWith("/") ? raw.slice(0, -1) : raw;
  assert(
    name.length > 0 && !name.includes("\0") && !name.includes("\\") && !posix.isAbsolute(name),
    "archive relative path required",
  );
  assert.equal(posix.normalize(name), name, "archive path must retain its one exact spelling");
  assert(
    !name.split("/").some((part) => part === ".." || part === "." || part === ""),
    "archive path escapes or aliases",
  );
  return name;
}
function time(deadlineMs: number): void {
  assert(
    Number.isSafeInteger(deadlineMs) && Date.now() < deadlineMs,
    "original artifact audit deadline reached",
  );
}
export async function authenticateZip(
  path: string,
  binding: ArchiveBinding,
  deadlineMs: number,
): Promise<readonly ZipEntry[]> {
  time(deadlineMs);
  const before = lstatSync(path, { bigint: true });
  assert(before.isFile() && !before.isSymbolicLink(), "one original regular ZIP required");
  assert.equal(before.size, BigInt(binding.bytes));
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path, { highWaterMark: 64 * 1024 })) {
    time(deadlineMs);
    assert(Buffer.isBuffer(chunk));
    bytes += chunk.length;
    assert(bytes <= binding.bytes, "ZIP body exceeds registered length");
    hash.update(chunk);
  }
  const after = lstatSync(path, { bigint: true });
  for (const field of ["dev", "ino", "size", "mtimeNs"] as const)
    assert.equal(after[field], before[field], "archive changed while authenticated");
  assert.equal(bytes, binding.bytes);
  assert.equal(hash.digest("hex"), binding.sha256, "whole official ZIP SHA differs");
  const entries = readZip(path);
  const seen = new Set<string>();
  for (const entry of entries) {
    time(deadlineMs);
    const name = archivePath(entry.name, entry.name.endsWith("/"));
    assert(!seen.has(name), "duplicate ZIP member");
    seen.add(name);
    const kind = (entry.externalAttr >>> 16) & 0o170000;
    assert(
      kind === 0 || kind === 0o100000 || (kind === 0o040000 && entry.name.endsWith("/")),
      "ZIP special member refused",
    );
    assert(Number.isSafeInteger(entry.size) && entry.size >= 0);
  }
  return entries;
}
export async function consumeZipMember(
  path: string,
  entry: ZipEntry,
  deadlineMs: number,
  retain = false,
): Promise<{ image: FileDigest; data: Buffer | null; prefix: Buffer }> {
  assert(!retain || entry.size <= protocolBufferLimit, "bounded protocol materialization required");
  const hash = createHash("sha256"),
    chunks: Buffer[] = [];
  let prefix = Buffer.alloc(0),
    bytes = 0;
  for await (const chunk of zipEntryChunks(path, entry)) {
    time(deadlineMs);
    bytes += chunk.length;
    assert(bytes <= entry.size);
    hash.update(chunk);
    if (prefix.length < 64) prefix = Buffer.concat([prefix, chunk.subarray(0, 64 - prefix.length)]);
    if (retain) chunks.push(chunk);
  }
  assert.equal(bytes, entry.size);
  return {
    image: { bytes, sha256: hash.digest("hex") },
    data: retain ? Buffer.concat(chunks, bytes) : null,
    prefix,
  };
}
/** onMember runs only after its entire payload/padding is read. Archive success
 * is returned only after both tar terminal blocks, gzip EOF and ZIP size/CRC. */
export async function consumeRawTar(options: {
  zip: string;
  entry: ZipEntry;
  owner: string;
  limits: ArchiveReadLimits;
  retain: (path: string) => boolean;
  onMember: (path: string, image: FileDigest, data: Buffer | null) => void | Promise<void>;
}): Promise<{
  files: number;
  expandedBytes: number;
  memberDigests: Map<string, FileDigest>;
  compressed: FileDigest;
}> {
  const seen = new Set<string>(),
    memberDigests = new Map<string, FileDigest>();
  let active: { name: string; hash: Hash; bytes: number } | null = null,
    expandedBytes = 0,
    files = 0;
  const compressedHash = createHash("sha256");
  let compressedBytes = 0,
    zipComplete = false;
  const maximumExpanded = options.limits.expandedBytes;
  assert(Number.isSafeInteger(maximumExpanded) && maximumExpanded > 0);
  assert(Number.isSafeInteger(options.limits.maxMembers) && options.limits.maxMembers > 0);
  function header(member: Header): string {
    time(options.limits.deadlineMs);
    const name = archivePath(member.name, member.kind === "directory");
    assert(
      name === options.owner ||
        name.startsWith(options.owner + "/") ||
        name === "formatter-assessment" ||
        name.startsWith("formatter-assessment/"),
      "raw member outside declared owner",
    );
    assert(
      member.kind === "file" || member.kind === "directory",
      "raw links and special members refused",
    );
    assert(member.size <= BigInt(Number.MAX_SAFE_INTEGER));
    return name;
  }
  async function* source(): AsyncGenerator<Buffer> {
    for await (const chunk of zipEntryChunks(options.zip, options.entry)) {
      time(options.limits.deadlineMs);
      compressedHash.update(chunk);
      compressedBytes += chunk.length;
      yield chunk;
    }
    zipComplete = true;
  }
  for await (const member of evidenceTarStream(
    Readable.from(source()),
    (member) => {
      const name = header(member);
      assert(!seen.has(name), "duplicate tar member");
      seen.add(name);
      assert(seen.size <= options.limits.maxMembers, "registered raw member count bound");
      if (member.kind === "directory") assert.equal(member.size, 0n);
      return member.kind === "file" && options.retain(name);
    },
    protocolBufferLimit,
    {
      completeEnd: true,
      onChunk(member, chunk) {
        const name = header(member);
        assert.equal(member.kind, "file");
        if (active === null) active = { name, hash: createHash("sha256"), bytes: 0 };
        assert.equal(active.name, name, "interleaved member payload");
        active.hash.update(chunk);
        active.bytes += chunk.length;
        expandedBytes += chunk.length;
        assert(expandedBytes <= maximumExpanded, "registered raw expanded byte bound");
      },
      onEnd(member) {
        const name = header(member);
        if (member.kind === "directory") return;
        const bytes = active === null ? 0 : active.bytes;
        assert.equal(BigInt(bytes), member.size);
        const hash = active === null ? createHash("sha256") : active.hash;
        memberDigests.set(name, { bytes, sha256: hash.digest("hex") });
        active = null;
        files++;
      },
    },
  )) {
    if (member.kind !== "file") continue;
    const name = header(member),
      image = memberDigests.get(name);
    assert(image);
    await options.onMember(name, image, member.data);
  }
  time(options.limits.deadlineMs);
  assert.equal(active, null);
  assert.equal(zipComplete, true, "whole ZIP entry CRC/size must finish before archive credit");
  assert.equal(compressedBytes, options.entry.size);
  return {
    files,
    expandedBytes,
    memberDigests,
    compressed: { bytes: compressedBytes, sha256: compressedHash.digest("hex") },
  };
}
