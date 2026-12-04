import assert from "node:assert/strict";
import { createHash } from "node:crypto";

function range(bytes, offset, length) {
  assert(
    Number.isSafeInteger(offset) &&
      Number.isSafeInteger(length) &&
      offset >= 0 &&
      length >= 0 &&
      offset <= bytes.length &&
      length <= bytes.length - offset,
    "ELF section lies outside retained bytes",
  );
  return bytes.subarray(offset, offset + length);
}
function offset64(bytes, offset) {
  const value = bytes.readBigUInt64LE(offset);
  assert(value <= BigInt(Number.MAX_SAFE_INTEGER), "unsafe ELF offset or size");
  return Number(value);
}

// Read the complete raw executable section, including padding. Unsupported ELF
// encodings refuse; symbol names alone cannot establish code equivalence.
export function elfTextSection(bytes) {
  assert(bytes.length >= 64, "incomplete ELF header");
  assert(bytes.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])), "not ELF");
  assert.equal(bytes[4], 2, "requires ELF64");
  assert.equal(bytes[5], 1, "requires little-endian ELF");
  assert.equal(bytes[6], 1, "unknown ELF version");
  assert.equal(bytes.readUInt16LE(18), 62, "requires x86-64 ELF");
  assert.equal(bytes.readUInt16LE(58), 64, "unknown section header size");
  const count = bytes.readUInt16LE(60);
  const namesIndex = bytes.readUInt16LE(62);
  assert(count > 0 && namesIndex > 0 && namesIndex < count, "unsupported ELF section indices");
  const table = range(bytes, offset64(bytes, 40), count * 64);
  const header = (index) => range(table, index * 64, 64);
  const strings = header(namesIndex);
  assert.equal(strings.readUInt32LE(4), 3, "section names are not a string table");
  const names = range(bytes, offset64(strings, 24), offset64(strings, 32));
  const selected = [];
  for (let index = 0; index < count; index++) {
    const section = header(index);
    const start = section.readUInt32LE(0);
    assert(start < names.length, "section name outside table");
    const end = names.indexOf(0, start);
    assert(end >= start, "incomplete section name");
    if (names.toString("utf8", start, end) === ".text") selected.push(section);
  }
  assert.equal(selected.length, 1, "requires exactly one complete .text section");
  const section = selected[0];
  assert.equal(section.readUInt32LE(4), 1, ".text must retain actual bytes");
  assert.equal(section.readBigUInt64LE(8) & 6n, 6n, ".text must be allocated executable code");
  const text = range(bytes, offset64(section, 24), offset64(section, 32));
  assert(text.length > 0, "empty .text section");
  return { bytes: text, address: offset64(section, 16) };
}

export const elfText = (bytes) => elfTextSection(bytes).bytes;

export function exactTextIdentity(measured, diagnostic) {
  const original = elfTextSection(measured);
  const symbolized = elfTextSection(diagnostic);
  assert(
    original.bytes.equals(symbolized.bytes),
    "unqualified symbols: complete raw .text differs",
  );
  assert.equal(original.address, symbolized.address, "unqualified symbols: .text address differs");
  return {
    bytes: original.bytes.length,
    address: original.address,
    sha256: createHash("sha256").update(original.bytes).digest("hex"),
    equal: true,
  };
}
