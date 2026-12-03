/** Existing ZIP CRC stream + opt-in complete tar observer, no archive expansion. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import {
  readZip,
  zipEntryChunks,
  type ZipEntry,
} from "../tools/support/compat/github/artifact-payload-zip.ts";
import {
  evidenceTarStream,
  type EvidenceTarMember,
} from "../tools/benchmarks/scripts/cold-evidence-tar.ts";
import {
  Budget,
  fileImage,
  limits,
  MiB,
  remaining,
  safe,
  save,
  workStream,
  writeFd,
} from "./state.ts";

/** Same plain/ASCII central/local cross-checks as native-target-host-artifact. */
export function checkedZip(path: string): ZipEntry {
  const fd = openSync(path, "r"),
    size = lstatSync(path).size;
  const read = (position: number, length: number) => {
    assert(
      Number.isSafeInteger(position) &&
        position >= 0 &&
        length >= 0 &&
        length <= 65557 &&
        position + length <= size,
    );
    const b = Buffer.alloc(length);
    assert.equal(readSync(fd, b, 0, length, position), length);
    return b;
  };
  try {
    const length = Math.min(size, 65557),
      tail = read(size - length, length);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--)
      if (
        tail.readUInt32LE(i) === 0x06054b50 &&
        i + 22 + tail.readUInt16LE(i + 20) === tail.length
      ) {
        end = i;
        break;
      }
    assert(end >= 0);
    assert.equal(tail.readUInt16LE(end + 4), 0);
    assert.equal(tail.readUInt16LE(end + 6), 0);
    assert.equal(tail.readUInt16LE(end + 8), 1);
    assert.equal(tail.readUInt16LE(end + 10), 1);
    const absoluteEnd = size - length + end;
    assert(
      absoluteEnd < 20 || read(absoluteEnd - 20, 4).readUInt32LE(0) !== 0x07064b50,
      "frozen archives are not ZIP64",
    );
    const offset = tail.readUInt32LE(end + 16),
      directorySize = tail.readUInt32LE(end + 12);
    assert(directorySize >= 46 && directorySize <= 4096);
    assert.equal(offset + directorySize, absoluteEnd);
    const directory = read(offset, directorySize);
    assert.equal(directory.readUInt32LE(0), 0x02014b50);
    const nameLength = directory.readUInt16LE(28),
      extra = directory.readUInt16LE(30),
      comment = directory.readUInt16LE(32),
      name = directory.subarray(46, 46 + nameLength);
    assert.equal(46 + nameLength + extra + comment, directory.length);
    assert.equal(name.toString("ascii"), "product-diagnostic.tgz");
    assert(name.every((byte) => byte >= 32 && byte < 127));
    for (const at of [20, 24, 42]) assert(directory.readUInt32LE(at) < 0xffffffff);
    const entries = readZip(path);
    assert.equal(entries.length, 1);
    const entry = entries[0]!;
    assert.equal(entry.name, "product-diagnostic.tgz");
    assert([0, 8].includes(entry.method));
    assert.equal(entry.flags & 1, 0);
    const local = read(entry.offset, 30);
    assert.equal(local.readUInt32LE(0), 0x04034b50);
    assert.equal(local.readUInt16LE(6), entry.flags);
    assert.equal(local.readUInt16LE(8), entry.method);
    assert.equal(local.readUInt16LE(26), name.length);
    assert.deepEqual(read(entry.offset + 30, name.length), name);
    assert(
      entry.offset + 30 + name.length + local.readUInt16LE(28) + entry.compressedSize <= offset,
    );
    return entry;
  } finally {
    closeSync(fd);
  }
}

export interface Member {
  name: string;
  kind: EvidenceTarMember["kind"];
  bytes: number;
  sha256: string;
  utf8Error: string | null;
  elf: boolean;
}
export type Members = Map<string, Member>;
type Header = Omit<EvidenceTarMember, "data">;
function small(name: string): boolean {
  if (name.startsWith("evidence/elf/")) return false;
  if (/-(?:ordinary|symbolized)-(?:assembly|sections|symbols)\.(?:stdout|stderr)$/u.test(name))
    return false;
  return (
    name.startsWith("evidence/") ||
    [
      "control-evidence/controller-source.txt",
      "control-evidence/controls.tap",
      "control-evidence/controller.tgz",
    ].includes(name)
  );
}
export async function inspectArchive(
  zip: string,
  entry: ZipEntry,
  out: string,
  budget: Budget,
): Promise<Members> {
  const members: Members = new Map();
  const seen = new Set<string>();
  let state: ReturnType<typeof start> | null = null;
  function start(member: Header) {
    remaining();
    const name = safe(member.name);
    assert(name.length <= 1024);
    assert(
      member.kind === "file" || member.kind === "directory",
      "link/unknown tar member refused",
    );
    assert(!seen.has(name), "duplicate logical tar member");
    seen.add(name);
    assert(seen.size <= 10_000);
    assert(member.size <= BigInt(Number.MAX_SAFE_INTEGER));
    if (member.kind === "directory") assert.equal(member.size, 0n);
    const keep = member.kind === "file" && small(name);
    if (keep) assert(member.size <= 16n * BigInt(MiB), "small protocol member bound");
    let fd: number | null = null;
    if (keep) {
      const path = join(out, "members", name);
      mkdirSync(dirname(path), { recursive: true });
      fd = openSync(path, "wx", 0o600);
    }
    return {
      member,
      name,
      keep,
      fd,
      hash: createHash("sha256"),
      bytes: 0,
      first: Buffer.alloc(0),
      decoder:
        member.kind === "file" && /\.(?:stdout|stderr)$/u.test(name)
          ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
          : null,
      utf8Error: null as string | null,
    };
  }
  try {
    for await (const _row of evidenceTarStream(
      workStream(Readable.from(zipEntryChunks(zip, entry))),
      () => false,
      0,
      {
        completeEnd: true,
        onChunk(member, chunk) {
          remaining();
          state ??= start(member);
          assert.equal(state.member.name, member.name);
          state.hash.update(chunk);
          state.bytes += chunk.length;
          if (state.first.length < 64)
            state.first = Buffer.concat([state.first, chunk.subarray(0, 64 - state.first.length)]);
          if (state.decoder && state.utf8Error === null)
            try {
              state.decoder.decode(chunk, { stream: true });
            } catch (error) {
              state.utf8Error = error instanceof Error ? error.message : String(error);
            }
          if (state.fd !== null) {
            budget.charge("protocol", chunk.length);
            writeFd(state.fd, chunk);
          }
        },
        onEnd(member) {
          remaining();
          state ??= start(member);
          assert.equal(state.member.name, member.name);
          assert.equal(BigInt(state.bytes), member.size);
          if (state.decoder && state.utf8Error === null)
            try {
              state.decoder.decode();
            } catch (error) {
              state.utf8Error = error instanceof Error ? error.message : String(error);
            }
          if (state.fd !== null) {
            fsyncSync(state.fd);
            closeSync(state.fd);
            state.fd = null;
          }
          const elf = state.first.subarray(0, 6).toString("hex") === "7f454c460201";
          if (state.name.startsWith("evidence/elf/")) {
            assert(elf);
            assert.equal(state.first.readUInt16LE(18), 62);
            assert(member.size <= BigInt(limits.elf));
          }
          members.set(state.name, {
            name: state.name,
            kind: member.kind,
            bytes: state.bytes,
            sha256: state.hash.digest("hex"),
            utf8Error: state.utf8Error,
            elf,
          });
          state = null;
        },
      },
    )) {
    }
    remaining();
    assert.equal(state, null);
    save(join(out, "member-index.json"), [...members.values()], budget);
    for (const member of members.values())
      assert.equal(member.utf8Error, null, `invalid full raw UTF8: ${member.name}`);
    return members;
  } catch (error: unknown) {
    const unfinished = state as ReturnType<typeof start> | null;
    if (unfinished && unfinished.fd !== null) {
      closeSync(unfinished.fd);
      unfinished.fd = null;
    }
    save(
      join(out, "partial-member-index.json"),
      {
        complete: false,
        members: [...members.values()],
        error: error instanceof Error ? error.message : String(error),
      },
      budget,
    );
    throw error;
  }
}
export async function stageElf(
  zip: string,
  entry: ZipEntry,
  member: Member,
  path: string,
  budget: Budget,
): Promise<void> {
  assert(member.elf && member.kind === "file" && member.bytes <= limits.elf);
  assert.equal(budget.totals.elf, 0, "only one staged ELF allowed");
  let fd: number | null = null,
    count = 0;
  try {
    for await (const _row of evidenceTarStream(
      workStream(Readable.from(zipEntryChunks(zip, entry))),
      () => false,
      0,
      {
        completeEnd: true,
        onChunk(header, chunk) {
          remaining();
          if (safe(header.name) !== member.name) return;
          fd ??= openSync(path, "wx", 0o400);
          budget.charge("elf", chunk.length);
          writeFd(fd, chunk);
          count += chunk.length;
        },
        onEnd(header) {
          if (safe(header.name) === member.name) {
            assert.equal(count, member.bytes);
            assert(fd !== null);
            fsyncSync(fd);
            closeSync(fd);
            fd = null;
          }
        },
      },
    )) {
    }
    remaining();
    assert.equal(count, member.bytes);
    assert.deepEqual(await fileImage(path), { bytes: member.bytes, sha256: member.sha256 });
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export interface ArchiveTextWindow {
  offset: number;
  bytes: number;
  sha256: string;
}
/** Compare ordinary bytes from the authenticated archive against ONE staged
 * auxiliary ELF. No ordinary ELF or complete .text section is materialized. */
export async function compareArchivedText(options: {
  zip: string;
  entry: ZipEntry;
  ordinary: Member;
  text: ArchiveTextWindow;
  auxiliary: { path: string; offset: number; bytes: number };
}): Promise<{
  equal: boolean;
  ordinaryElfSha256: string;
  textSha256: string;
  textBytes: number;
  comparedBytes: number;
  maximumChunkBytes: number;
}> {
  const { ordinary, text, auxiliary } = options;
  assert(ordinary.elf && ordinary.kind === "file");
  for (const value of [text.offset, text.bytes, auxiliary.offset, auxiliary.bytes])
    assert(Number.isSafeInteger(value) && value >= 0);
  assert(text.bytes > 0 && text.offset + text.bytes <= ordinary.bytes);
  assert(auxiliary.offset + auxiliary.bytes <= lstatSync(auxiliary.path).size);
  const fd = openSync(auxiliary.path, "r"),
    wholeHash = createHash("sha256"),
    textHash = createHash("sha256");
  let bytes = 0,
    textBytes = 0,
    comparedBytes = 0,
    ended = 0,
    equal = text.bytes === auxiliary.bytes;
  try {
    for await (const _member of evidenceTarStream(
      workStream(Readable.from(zipEntryChunks(options.zip, options.entry))),
      () => false,
      0,
      {
        completeEnd: true,
        onChunk(header, chunk) {
          remaining();
          if (safe(header.name) !== ordinary.name) return;
          assert.equal(header.kind, "file");
          assert.equal(header.size, BigInt(ordinary.bytes));
          assert.equal(ended, 0, "ordinary archive member repeated");
          wholeHash.update(chunk);
          const begin = Math.max(bytes, text.offset),
            end = Math.min(bytes + chunk.length, text.offset + text.bytes);
          for (let at = begin; at < end;) {
            const length = Math.min(64 * 1024, end - at),
              source = chunk.subarray(at - bytes, at - bytes + length),
              relative = at - text.offset;
            textHash.update(source);
            textBytes += length;
            const count = Math.max(0, Math.min(length, auxiliary.bytes - relative));
            if (count !== length) equal = false;
            if (count > 0) {
              const target = Buffer.alloc(count);
              assert.equal(readSync(fd, target, 0, count, auxiliary.offset + relative), count);
              if (!target.equals(source.subarray(0, count))) equal = false;
              comparedBytes += count;
            }
            at += length;
          }
          bytes += chunk.length;
          assert(bytes <= ordinary.bytes);
        },
        onEnd(header) {
          if (safe(header.name) !== ordinary.name) return;
          remaining();
          assert.equal(header.kind, "file");
          assert.equal(bytes, ordinary.bytes);
          ended++;
        },
      },
    )) {
    }
    remaining();
    assert.equal(ended, 1);
    assert.equal(bytes, ordinary.bytes);
    assert.equal(textBytes, text.bytes);
    const ordinaryElfSha256 = wholeHash.digest("hex"),
      textSha256 = textHash.digest("hex");
    assert.equal(ordinaryElfSha256, ordinary.sha256);
    assert.equal(textSha256, text.sha256);
    assert.equal(comparedBytes, Math.min(text.bytes, auxiliary.bytes));
    return {
      equal,
      ordinaryElfSha256,
      textSha256,
      textBytes,
      comparedBytes,
      maximumChunkBytes: 64 * 1024,
    };
  } finally {
    closeSync(fd);
  }
}
