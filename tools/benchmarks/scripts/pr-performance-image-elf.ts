/** Exact image evidence only: no section, build-id or source-path normalization. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ehFrameStarts } from "./typecheck-profile-elf.ts";

export const bytesHash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const safe = (value: bigint) => {
  assert.ok(value <= BigInt(Number.MAX_SAFE_INTEGER));
  return Number(value);
};

export function elfImage(bytes: Buffer) {
  assert.ok(bytes.length >= 64);
  assert.equal(bytes.readUInt32BE(0), 0x7f454c46);
  assert.equal(bytes[4], 2, "ELF64 only");
  assert.equal(bytes[5], 1, "little-endian only");
  assert.equal(bytes[6], 1);
  assert.equal(bytes.readUInt32LE(20), 1);
  assert.ok([2, 3].includes(bytes.readUInt16LE(16)));
  assert.equal(bytes.readUInt16LE(18), 62, "actual x86-64 CLI only");
  const span = (offset: number, size: number) => {
    assert.ok(Number.isSafeInteger(offset) && offset >= 0);
    assert.ok(Number.isSafeInteger(size) && size >= 0);
    assert.ok(offset + size <= bytes.length);
    return bytes.subarray(offset, offset + size);
  };
  const phoff = safe(bytes.readBigUInt64LE(32));
  const shoff = safe(bytes.readBigUInt64LE(40));
  const phsize = bytes.readUInt16LE(54),
    phcount = bytes.readUInt16LE(56);
  const shsize = bytes.readUInt16LE(58),
    shcount = bytes.readUInt16LE(60);
  assert.equal(bytes.readUInt16LE(52), 64);
  assert.equal(phsize, 56);
  assert.ok(phcount > 0);
  assert.equal(shsize, 64);
  assert.ok(shcount > 0);
  const programHeaders = span(phoff, phsize * phcount);
  const programs = Array.from({ length: phcount }, (_, index) => {
    const at = phoff + phsize * index;
    const row = {
      type: bytes.readUInt32LE(at),
      flags: bytes.readUInt32LE(at + 4),
      offset: safe(bytes.readBigUInt64LE(at + 8)),
      address: safe(bytes.readBigUInt64LE(at + 16)),
      fileSize: safe(bytes.readBigUInt64LE(at + 32)),
      memorySize: safe(bytes.readBigUInt64LE(at + 40)),
      alignment: safe(bytes.readBigUInt64LE(at + 48)),
    };
    span(row.offset, row.fileSize);
    assert.ok(row.memorySize >= row.fileSize);
    return row;
  });
  assert.ok(programs.some((row) => row.type === 1 && row.fileSize > 0 && (row.flags & 5) === 5));
  span(shoff, shsize * shcount);
  const raw = Array.from({ length: shcount }, (_, index) => {
    const at = shoff + index * shsize;
    return {
      nameOffset: bytes.readUInt32LE(at),
      type: bytes.readUInt32LE(at + 4),
      flags: safe(bytes.readBigUInt64LE(at + 8)),
      address: safe(bytes.readBigUInt64LE(at + 16)),
      offset: safe(bytes.readBigUInt64LE(at + 24)),
      size: safe(bytes.readBigUInt64LE(at + 32)),
      link: bytes.readUInt32LE(at + 40),
      info: bytes.readUInt32LE(at + 44),
      alignment: safe(bytes.readBigUInt64LE(at + 48)),
      entrySize: safe(bytes.readBigUInt64LE(at + 56)),
    };
  });
  const names = raw[bytes.readUInt16LE(62)];
  assert.ok(names);
  assert.equal(names.type, 3);
  const strings = span(names.offset, names.size);
  const sections = raw.map(({ nameOffset, ...row }) => {
    assert.ok(nameOffset < strings.length);
    const end = strings.indexOf(0, nameOffset);
    assert.ok(end >= nameOffset);
    const name = strings.toString("utf8", nameOffset, end);
    const payload = row.type === 8 ? null : span(row.offset, row.size);
    return { name, ...row, sha256: payload === null ? null : bytesHash(payload) };
  });
  assert.equal(new Set(sections.map((row) => row.name)).size, sections.length);
  const text = sections.find((row) => row.name === ".text");
  const data = sections.find((row) => row.name === ".rodata");
  const unwind = sections.find((row) => row.name === ".eh_frame_hdr");
  assert.ok(
    text && text.type === 1 && text.sha256 !== null && text.size > 0 && (text.flags & 6) === 6,
  );
  assert.ok(
    data && data.type === 1 && data.sha256 !== null && data.size > 0 && (data.flags & 6) === 2,
  );
  assert.ok(unwind && unwind.type === 1 && unwind.sha256 !== null && unwind.size >= 12);
  const executable = sections.filter((row) => (row.flags & 4) !== 0 && row.size > 0);
  for (const section of executable)
    assert.ok(
      programs.some(
        (row) =>
          row.type === 1 &&
          (row.flags & 1) !== 0 &&
          section.offset >= row.offset &&
          section.offset + section.size <= row.offset + row.fileSize &&
          section.address === row.address + section.offset - row.offset,
      ),
    );
  const header = span(unwind.offset, unwind.size);
  assert.ok(
    12 + header.readUInt32LE(8) * 8 <= header.length,
    "retain every complete EH-header table entry",
  );
  const starts = ehFrameStarts(header, unwind.address);
  assert.ok(starts.length > 0);
  // These partitions use the header's initial-location entries only. They do
  // not validate FDE pointers/ranges or establish named function identities.
  const unwindStartPartitions = starts.map((start, index) => {
    assert.ok(index === 0 || start > starts[index - 1]!);
    const section = executable.find(
      (row) => start >= row.address && start < row.address + row.size,
    );
    assert.ok(section, "every unwind start must point inside a real executable section");
    const end = Math.min(
      starts[index + 1] ?? Number.MAX_SAFE_INTEGER,
      section.address + section.size,
    );
    assert.ok(end > start);
    return {
      start,
      end,
      section: section.name,
      sha256: bytesHash(span(section.offset + start - section.address, end - start)),
    };
  });
  return {
    bytes: bytes.length,
    sha256: bytesHash(bytes),
    headerSha256: bytesHash(span(0, 64)),
    programHeadersSha256: bytesHash(programHeaders),
    sectionHeadersSha256: bytesHash(span(shoff, shsize * shcount)),
    programs,
    sections,
    unwindStartPartitions,
  };
}

export function compareElfImages(base: Buffer, head: Buffer) {
  const a = elfImage(base),
    b = elfImage(head);
  const executable = (rows: typeof a.sections) => rows.filter((row) => (row.flags & 4) !== 0);
  const allocated = (rows: typeof a.sections) => rows.filter((row) => (row.flags & 2) !== 0);
  return {
    base: a,
    head: b,
    wholeImagesEqual: base.equals(head),
    executableSectionsEqual: isDeepStrictEqual(executable(a.sections), executable(b.sections)),
    allocatedSectionsEqual: isDeepStrictEqual(allocated(a.sections), allocated(b.sections)),
    unwindStartPartitionsEqual: isDeepStrictEqual(a.unwindStartPartitions, b.unwindStartPartitions),
    differingSections: [...new Set([...a.sections, ...b.sections].map((row) => row.name))].filter(
      (name) =>
        !isDeepStrictEqual(
          a.sections.find((row) => row.name === name),
          b.sections.find((row) => row.name === name),
        ),
    ),
  };
}
