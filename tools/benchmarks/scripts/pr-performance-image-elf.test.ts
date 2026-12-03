import assert from "node:assert/strict";
import test from "node:test";
import { compareElfImages, elfImage } from "./pr-performance-image-elf.ts";
import { main } from "./pr-performance-observation.ts";

/** Structural parser controls only; these bytes are never native CLI evidence. */
function fixture() {
  const bytes = Buffer.alloc(576);
  bytes.writeUInt32BE(0x7f454c46);
  bytes[4] = 2;
  bytes[5] = 1;
  bytes[6] = 1;
  bytes.writeUInt16LE(3, 16);
  bytes.writeUInt16LE(62, 18);
  bytes.writeUInt32LE(1, 20);
  bytes.writeBigUInt64LE(64n, 32);
  bytes.writeBigUInt64LE(256n, 40);
  bytes.writeUInt16LE(64, 52);
  bytes.writeUInt16LE(56, 54);
  bytes.writeUInt16LE(1, 56);
  bytes.writeUInt16LE(64, 58);
  bytes.writeUInt16LE(5, 60);
  bytes.writeUInt16LE(4, 62);
  bytes.writeUInt32LE(1, 64);
  bytes.writeUInt32LE(5, 68);
  bytes.writeBigUInt64LE(0xf80n, 80);
  bytes.writeBigUInt64LE(576n, 96);
  bytes.writeBigUInt64LE(576n, 104);
  bytes.set([0x90, 0x90, 0xc3, 0x90], 128);
  bytes.write("abc\0", 132);
  bytes.set([1, 0x1b, 0x03, 0x3b], 136);
  bytes.writeUInt32LE(1, 144);
  bytes.writeInt32LE(0x1000 - 0x1008, 148);
  const names = Buffer.from("\0.text\0.rodata\0.eh_frame_hdr\0.shstrtab\0");
  bytes.set(names, 160);
  const row = (
    index: number,
    name: string,
    type: number,
    flags: number,
    address: number,
    offset: number,
    size: number,
  ) => {
    const at = 256 + 64 * index;
    bytes.writeUInt32LE(names.indexOf(name), at);
    bytes.writeUInt32LE(type, at + 4);
    for (const [field, value] of [
      [8, flags],
      [16, address],
      [24, offset],
      [32, size],
    ] as const)
      bytes.writeBigUInt64LE(BigInt(value), at + field);
  };
  row(0, "\0", 0, 0, 0, 0, 0);
  row(1, ".text", 1, 6, 0x1000, 128, 4);
  row(2, ".rodata", 1, 2, 0x1004, 132, 4);
  row(3, ".eh_frame_hdr", 1, 2, 0x1008, 136, 20);
  row(4, ".shstrtab", 3, 0, 0, 160, names.length);
  return bytes;
}
test("whole image equality includes positive code/data/unwind evidence", () => {
  const a = fixture(),
    r = compareElfImages(a, Buffer.from(a));
  assert.equal(r.wholeImagesEqual, true);
  assert.equal(r.executableSectionsEqual, true);
  assert.equal(r.allocatedSectionsEqual, true);
  assert.equal(r.base.unwindStartPartitions.length, 1);
});
test("code, data, headers and unnamed gaps cannot become whole-image closure", () => {
  for (const offset of [128, 132, 24, 220]) {
    const base = fixture(),
      changed = Buffer.from(base);
    changed[offset] = changed[offset]! ^ 1;
    const result = compareElfImages(base, changed);
    assert.equal(result.wholeImagesEqual, false);
    if (offset === 128) assert.equal(result.executableSectionsEqual, false);
    if (offset === 132) {
      assert.equal(result.executableSectionsEqual, true);
      assert.equal(result.allocatedSectionsEqual, false);
    }
  }
});
test("malformed/truncated ELF and absent positive data/unwind refuse", () => {
  assert.throws(() => elfImage(fixture().subarray(0, 570)));
  for (const mutate of [
    (b: Buffer) => {
      b[5] = 2;
    },
    (b: Buffer) => {
      b.writeBigUInt64LE(0n, 256 + 64 * 2 + 32);
    },
    (b: Buffer) => {
      b.writeUInt32LE(0, 144);
    },
    (b: Buffer) => {
      b.writeUInt32LE(8, 256 + 64 + 4);
    },
    (b: Buffer) => {
      b.writeUInt32LE(8, 256 + 64 * 2 + 4);
    },
    (b: Buffer) => {
      b.writeBigUInt64LE(16n, 256 + 64 * 3 + 32);
    },
  ]) {
    const bytes = fixture();
    mutate(bytes);
    assert.throws(() => elfImage(bytes));
  }
});

test("the explicit image-only entry refuses wrong pins before any workload collection", () => {
  const original = process.env.VIZE_PR_IMAGE_CLOSURE_ONLY;
  process.env.VIZE_PR_IMAGE_CLOSURE_ONLY = "1";
  try {
    assert.throws(
      () =>
        main([
          "--base-source",
          "f".repeat(40),
          "--head-source",
          "f".repeat(40),
          "--base-bin",
          "/absent/base",
          "--head-bin",
          "/absent/head",
          "--build-receipts",
          "/absent/receipts",
          "--out",
          "/absent/output",
        ]),
      /frozen source-pair admission/u,
    );
  } finally {
    if (original === undefined) delete process.env.VIZE_PR_IMAGE_CLOSURE_ONLY;
    else process.env.VIZE_PR_IMAGE_CLOSURE_ONLY = original;
  }
});
