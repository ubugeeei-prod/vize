import assert from "node:assert/strict";
import { PIN, sha } from "./common.mjs";

function safe(value) {
  const number = Number(value);
  assert(Number.isSafeInteger(number) && number >= 0);
  return number;
}
export function elfSections(bytes) {
  assert(bytes.length >= 64);
  assert.deepEqual([...bytes.subarray(0, 6)], [127, 69, 76, 70, 2, 1]);
  const offset = safe(bytes.readBigUInt64LE(40));
  const size = bytes.readUInt16LE(58), count = bytes.readUInt16LE(60);
  const strings = bytes.readUInt16LE(62);
  assert(size === 64 && count > 0 && strings < count && offset + size * count <= bytes.length);
  const headers = Array.from({ length: count }, (_, i) => {
    const at = offset + i * size;
    return {
      name: bytes.readUInt32LE(at),
      address: safe(bytes.readBigUInt64LE(at + 16)),
      offset: safe(bytes.readBigUInt64LE(at + 24)),
      size: safe(bytes.readBigUInt64LE(at + 32)),
    };
  });
  const stringHeader = headers[strings];
  assert(stringHeader.offset + stringHeader.size <= bytes.length);
  const table = bytes.subarray(stringHeader.offset, stringHeader.offset + stringHeader.size);
  return Object.fromEntries(headers.map((h) => {
    assert(h.name < table.length);
    const end = table.indexOf(0, h.name);
    assert(end >= h.name);
    return [table.subarray(h.name, end).toString("utf8"), h];
  }));
}
export function decodeGoRanges(bytes, pin = PIN.go) {
  assert.equal(sha(bytes), pin.image_sha256);
  assert.equal(bytes.readUInt16LE(16), 2, "fixed native ET_EXEC required");
  const sections = elfSections(bytes), text = sections[".text"], header = sections[".gopclntab"];
  assert(text && header && header.offset + header.size <= bytes.length);
  const data = bytes.subarray(header.offset, header.offset + header.size);
  assert.equal(data.length, pin.pclntab_bytes);
  assert.equal(sha(data), pin.pclntab_sha256);
  assert.equal(data.readUInt32LE(0), 0xfffffff1);
  assert.deepEqual([...data.subarray(4, 8)], [0, 0, 1, 8]);
  const count = safe(data.readBigUInt64LE(8));
  const functions = safe(data.readBigUInt64LE(32));
  const records = safe(data.readBigUInt64LE(64));
  assert.equal(count, pin.range_count);
  assert(records + (count + 1) * 8 <= data.length);
  const ranges = [];
  for (let i = 0; i < count; i++) {
    const entry = data.readUInt32LE(records + i * 8);
    const next = data.readUInt32LE(records + (i + 1) * 8);
    const record = records + data.readUInt32LE(records + i * 8 + 4);
    assert(record + 8 <= data.length);
    assert.equal(data.readUInt32LE(record), entry);
    const at = functions + data.readInt32LE(record + 4);
    assert(at >= functions && at < data.length);
    const end = data.indexOf(0, at);
    assert(end >= at);
    assert(entry < next && next <= text.size);
    const name = data.subarray(at, end).toString("utf8");
    assert(name.length > 0 && Buffer.from(name).equals(data.subarray(at, end)));
    // Key order matches the declared canonical sorted-key UTF8 JSON.
    ranges.push({ end: text.address + next, name, start: text.address + entry });
  }
  for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i - 1].end, ranges[i].start);
  assert.equal(text.address + text.size - ranges.at(-1).end, pin.trailing_text_bytes);
  assert.equal(sha(Buffer.from(JSON.stringify(ranges))), pin.canonical_ranges_sha256);
  return { ranges, text, pclntab_sha256: sha(data) };
}
export function containingRange(ranges, pc) {
  let low = 0, high = ranges.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ranges[middle].start <= pc) low = middle + 1;
    else high = middle;
  }
  const range = ranges[low - 1];
  return range && pc < range.end ? range : null;
}
