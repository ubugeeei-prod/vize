import assert from "node:assert/strict";
import test from "node:test";
import { elfIdentity } from "./native.ts";

test("normal ELF custody requires actual64bit little-endian x86_64 executable header", () => {
  const header = Buffer.alloc(64);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(header);
  header.writeUInt16LE(3, 16);
  header.writeUInt16LE(62, 18);
  header.writeUInt32LE(1, 20);
  header.writeUInt16LE(64, 52);
  assert.deepEqual(elfIdentity(header), {
    class: 64,
    byteOrder: "little",
    type: 3,
    machine: 62,
    headerBytes: 64,
  });
  for (const [offset, value] of [
    [0, 0],
    [4, 1],
    [5, 2],
    [6, 0],
    [16, 1],
    [18, 183],
    [20, 0],
    [52, 0],
  ] as const) {
    const changed = Buffer.from(header);
    changed[offset] = value;
    assert.throws(() => elfIdentity(changed));
  }
  assert.throws(() => elfIdentity(header.subarray(0, 63)));
});
