import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { elfText, exactTextIdentity } from "./autofix-owned-profile-elf.mjs";

function fixture() {
  const bytes = Buffer.alloc(512);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  bytes.writeUInt16LE(62, 18);
  bytes.writeBigUInt64LE(64n, 40);
  bytes.writeUInt16LE(64, 58);
  bytes.writeUInt16LE(3, 60);
  bytes.writeUInt16LE(1, 62);
  const names = Buffer.from("\0.shstrtab\0.text\0");
  bytes.writeUInt32LE(1, 128);
  bytes.writeUInt32LE(3, 132);
  bytes.writeBigUInt64LE(256n, 152);
  bytes.writeBigUInt64LE(BigInt(names.length), 160);
  bytes.set(names, 256);
  bytes.writeUInt32LE(names.indexOf(".text"), 192);
  bytes.writeUInt32LE(1, 196);
  bytes.writeBigUInt64LE(6n, 200);
  bytes.writeBigUInt64LE(320n, 216);
  bytes.writeBigUInt64LE(4n, 224);
  bytes.set([0x90, 0x90, 0x90, 0xc3], 320);
  return bytes;
}

test("attribution requires every raw text byte and permits only non-code differences", () => {
  const measured = fixture();
  const diagnostic = Buffer.from(measured);
  diagnostic[500] = 42;
  const text = Buffer.from([0x90, 0x90, 0x90, 0xc3]);
  assert.deepEqual(elfText(measured), text);
  assert.deepEqual(exactTextIdentity(measured, diagnostic), {
    bytes: 4,
    address: 0,
    sha256: createHash("sha256").update(text).digest("hex"),
    equal: true,
  });
  diagnostic[323] = 0xcc;
  assert.throws(() => exactTextIdentity(measured, diagnostic), /complete raw .text differs/);
});

test("matching bytes at a different address cannot qualify symbol attribution", () => {
  const measured = fixture();
  const diagnostic = Buffer.from(measured);
  diagnostic.writeBigUInt64LE(0x1000n, 208);
  assert.throws(() => exactTextIdentity(measured, diagnostic), /.text address differs/);
});

for (const [name, mutate] of [
  [
    "magic",
    (bytes) => {
      bytes[0] = 0;
    },
  ],
  [
    "class",
    (bytes) => {
      bytes[4] = 1;
    },
  ],
  [
    "endianness",
    (bytes) => {
      bytes[5] = 2;
    },
  ],
  ["architecture", (bytes) => bytes.writeUInt16LE(183, 18)],
  ["header size", (bytes) => bytes.writeUInt16LE(32, 58)],
  ["extended counts", (bytes) => bytes.writeUInt16LE(0, 60)],
  ["foreign name table", (bytes) => bytes.writeUInt16LE(3, 62)],
  ["unsafe offset", (bytes) => bytes.writeBigUInt64LE(2n ** 63n, 40)],
  ["absent table bytes", (bytes) => bytes.writeBigUInt64LE(500n, 40)],
  ["foreign name offset", (bytes) => bytes.writeUInt32LE(100, 192)],
  [
    "missing text",
    (bytes) => {
      bytes[267] = 0x78;
    },
  ],
  ["unbacked text", (bytes) => bytes.writeUInt32LE(8, 196)],
  ["non-executable text", (bytes) => bytes.writeBigUInt64LE(2n, 200)],
  ["empty text", (bytes) => bytes.writeBigUInt64LE(0n, 224)],
  ["truncated text", (bytes) => bytes.writeBigUInt64LE(512n, 224)],
]) {
  test(`reject ${name}`, () => {
    const bytes = fixture();
    mutate(bytes);
    assert.throws(() => elfText(bytes));
  });
}
test("reject an incomplete ELF header", () => {
  assert.throws(() => elfText(fixture().subarray(0, 63)), /incomplete ELF header/);
});
