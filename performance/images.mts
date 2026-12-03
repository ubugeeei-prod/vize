/** Future authenticated staging only. Never downloads, builds, or executes a product. */
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";
import { equal, requireThat, sha256, unique } from "../tools/guards.mts";
import type { ImageIdentity, PerformanceProtocol } from "./protocol.mts";

export interface ZipEntry { name: string; compressed: number; bytes: number; method: number; flags: number; local: number; central: number }
const COMPRESSED_ARCHIVE_LIMIT = 100 * 1024 * 1024;
const IMAGE_LIMIT = 32 * 1024 * 1024;
function physicalDirectory(path: string): void {
  requireThat(isAbsolute(path) && realpathSync(path) === path && lstatSync(path).isDirectory() && !lstatSync(path).isSymbolicLink(), "canonical physical staging directory required");
}
export function stagingOutputPath(output: string, archives: string, canonicalParent: string): string {
  requireThat(isAbsolute(output), "absolute image output owner required"); const normalized = resolve(output);
  equal(canonicalParent, dirname(normalized), "image output existing parent must be canonical; alias traversal refused");
  requireThat(normalized !== archives && !normalized.startsWith(`${archives}/`), "image staging must not mutate immutable archives"); return normalized;
}
function take(fd: number, offset: number, length: number, size: number): Buffer {
  requireThat(Number.isSafeInteger(offset) && Number.isSafeInteger(length) && offset >= 0 && length >= 0 && offset + length <= size, "ZIP read outside authenticated archive");
  const bytes = Buffer.alloc(length); let done = 0;
  while (done < length) { const count = readSync(fd, bytes, done, length - done, offset + done); requireThat(count > 0, "truncated ZIP physical read"); done += count; }
  return bytes;
}
export function centralEntries(tail: Buffer, tailOffset: number, size: number, read: (offset: number, length: number) => Buffer): ZipEntry[] {
  let end = -1;
  for (let index = tail.length - 22; index >= 0; index--) {
    if (tail.readUInt32LE(index) === 0x06054b50 && index + 22 + tail.readUInt16LE(index + 20) === tail.length) { end = index; break; }
  }
  requireThat(end >= 0, "complete ZIP end record required");
  equal([tail.readUInt16LE(end + 4), tail.readUInt16LE(end + 6)], [0, 0], "single-disk archive");
  const count = tail.readUInt16LE(end + 10), localCount = tail.readUInt16LE(end + 8);
  requireThat(count === localCount && count > 0 && count < 65535, "bounded ordinary ZIP entry census");
  const length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
  requireThat(start + length === tailOffset + end && start + length <= size && length <= 4 * 1024 * 1024, "exact ordinary central directory bounds");
  const central = read(start, length), entries: ZipEntry[] = []; let cursor = 0;
  for (let ordinal = 0; ordinal < count; ordinal++) {
    requireThat(cursor + 46 <= central.length && central.readUInt32LE(cursor) === 0x02014b50, "ZIP central record required");
    const flags = central.readUInt16LE(cursor + 8), method = central.readUInt16LE(cursor + 10), compressed = central.readUInt32LE(cursor + 20), bytes = central.readUInt32LE(cursor + 24);
    const nameLength = central.readUInt16LE(cursor + 28), extra = central.readUInt16LE(cursor + 30), comment = central.readUInt16LE(cursor + 32), local = central.readUInt32LE(cursor + 42);
    requireThat(cursor + 46 + nameLength + extra + comment <= central.length && local < start, "bounded ZIP central member");
    requireThat(central.readUInt16LE(cursor + 34) === 0 && compressed < 0xffffffff && bytes < 0xffffffff && local < 0xffffffff, "multi-disk/ZIP64 members unsupported");
    const encoded = central.subarray(cursor + 46, cursor + 46 + nameLength), name = encoded.toString("utf8");
    requireThat(Buffer.from(name).equals(encoded) && name.length > 0 && !name.includes("\0"), "lossless ZIP member name");
    // No archive member name is used to construct a destination. Only exact pre-pinned ELF names are selected.
    entries.push({ name, compressed, bytes, method, flags, local, central: start }); cursor += 46 + nameLength + extra + comment;
  }
  equal(cursor, central.length, "central directory complete consumption"); unique(entries.map((entry) => entry.name), "ZIP exact member names"); return entries;
}
export function imagePayload(entry: ZipEntry, image: ImageIdentity, read: (offset: number, length: number) => Buffer): Buffer {
  equal([entry.name, entry.bytes], [image.member_path, image.bytes], "exact authenticated image member");
  requireThat(entry.bytes <= IMAGE_LIMIT && entry.compressed <= COMPRESSED_ARCHIVE_LIMIT && (entry.method === 0 || entry.method === 8) && (entry.flags & 0x0001) === 0, "bounded unencrypted image compression");
  const header = read(entry.local, 30); requireThat(header.readUInt32LE(0) === 0x04034b50, "ZIP local header required");
  equal([header.readUInt16LE(6), header.readUInt16LE(8)], [entry.flags, entry.method], "local/central flags and compression");
  const nameLength = header.readUInt16LE(26), extra = header.readUInt16LE(28), nameBytes = read(entry.local + 30, nameLength);
  requireThat(nameBytes.equals(Buffer.from(entry.name)), "local/central exact name");
  const start = entry.local + 30 + nameLength + extra;
  requireThat(start + entry.compressed <= entry.central, "image overlaps central directory");
  const compressed = read(start, entry.compressed), bytes = entry.method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: image.bytes });
  equal([bytes.length, sha256(bytes), bytes.subarray(0, 64).toString("hex")], [image.bytes, image.sha256, image.header64_hex], "actual full ELF64 bytes/header/source pin"); return bytes;
}
function archiveHash(path: string, expected: { bytes: number; sha256: string }): void {
  requireThat(realpathSync(path) === path && lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink(), "physical archive required");
  equal(lstatSync(path).size, expected.bytes, "API-bound compressed archive size");
  const fd = openSync(path, "r"), digest = createHash("sha256"), chunk = Buffer.alloc(1024 * 1024); let count = 0;
  try { for (;;) { const size = readSync(fd, chunk, 0, chunk.length, null); if (size === 0) break; count += size; requireThat(count <= expected.bytes, "archive size grew during authentication"); digest.update(chunk.subarray(0, size)); } }
  finally { closeSync(fd); }
  equal([count, digest.digest("hex")], [expected.bytes, expected.sha256], "actual a8 API-bound compressed archive digest");
}
/** A root-reviewed activation may call this once. Caller must download each exact artifact ID once, with no fallback. */
export function stageAuthenticatedImages(protocol: PerformanceProtocol, archivesRoot: string, output: string) {
  physicalDirectory(archivesRoot); output = stagingOutputPath(output, archivesRoot, realpathSync(dirname(output)));
  requireThat(!existsSync(output), "fresh image staging owner required; no overwrite/retry");
  for (const artifact of protocol.artifacts) archiveHash(join(archivesRoot, `${artifact.id}.zip`), artifact);
  // All six complete archive hashes pass before the first selected member is decoded or written.
  mkdirSync(output); mkdirSync(join(output, "binaries"));
  writeFileSync(join(output, "staging-intent.json"), `${JSON.stringify({ schema: "vize.l3-owner-a8-image-staging.v1", a8: protocol.a8, archives: protocol.artifacts, images: protocol.images, executable_invocations: 0 })}\n`, { flag: "wx" });
  const staged: { id: string; bytes: number; sha256: string; artifact_id: number; member_path: string }[] = [];
  for (const artifact of protocol.artifacts) {
    const path = join(archivesRoot, `${artifact.id}.zip`), fd = openSync(path, "r");
    try {
      equal(lstatSync(path).size, artifact.bytes, "authenticated archive remains exact size");
      const read = (offset: number, length: number) => take(fd, offset, length, artifact.bytes), tailLength = Math.min(artifact.bytes, 65_557);
      const entries = centralEntries(read(artifact.bytes - tailLength, tailLength), artifact.bytes - tailLength, artifact.bytes, read);
      for (const image of protocol.images.filter((entry) => entry.artifact_id === artifact.id)) {
        const entry = entries.find((value) => value.name === image.member_path); requireThat(entry !== undefined, "authenticated source image absent from archive");
        const bytes = imagePayload(entry, image, read), target = join(output, image.relative_path);
        writeFileSync(target, bytes, { flag: "wx", mode: 0o555 }); equal(sha256(readFileSync(target)), image.sha256, "durable selected image bytes");
        staged.push({ id: image.id, bytes: bytes.length, sha256: image.sha256, artifact_id: artifact.id, member_path: image.member_path });
        writeFileSync(join(output, `${image.id}.staged.json`), `${JSON.stringify(staged[staged.length - 1])}\n`, { flag: "wx" });
      }
    } finally { closeSync(fd); }
  }
  equal(staged.length, 12, "all12 current source-specific images staged");
  const result = { schema: "vize.l3-owner-a8-image-staging-complete.v1", a8: protocol.a8, images: staged, executable_invocations: 0 };
  writeFileSync(join(output, "staging-complete.json"), `${JSON.stringify(result)}\n`, { flag: "wx" }); return result;
}
