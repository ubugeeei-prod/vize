import assert from "node:assert/strict";
import { test } from "node:test";
import { mapTextSymbols } from "./autofix-owned-profile-mapping.mjs";

function fixture(address) {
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
  bytes.writeBigUInt64LE(BigInt(address), 208);
  bytes.writeBigUInt64LE(320n, 216);
  bytes.writeBigUInt64LE(4n, 224);
  bytes.set([0x90, 0x90, 0x90, 0xc3], 320);
  return bytes;
}
const symbol = { address: 0x2001, size: 3, names: ["owner::apply", "owner::alias"] };

test("identical full text maps diagnostic symbols to original offsets with all aliases", () => {
  const proof = mapTextSymbols(fixture(0x1000), fixture(0x2000), [symbol]);
  assert.equal(proof.measured.text_sha256, proof.diagnostic.text_sha256);
  assert.equal(proof.address_delta, 0x1000);
  assert.deepEqual(proof.functions, [
    {
      names: symbol.names,
      offset: 1,
      size: 3,
      diagnostic_address: 0x2001,
      measured_address: 0x1001,
    },
  ]);
});

test("a byte difference outside the chosen symbol still refuses the whole mapping", () => {
  const diagnostic = fixture(0x2000);
  diagnostic[320] = 0xcc;
  assert.throws(
    () => mapTextSymbols(fixture(0x1000), diagnostic, [symbol]),
    /complete raw .text differs/,
  );
});

test("symbol bounds, integer precision, and aliases must be explicit", () => {
  for (const changed of [
    { address: 0x1fff },
    { address: 0x2004 },
    { size: 0 },
    { size: 4 },
    { address: Number.MAX_SAFE_INTEGER + 1 },
    { size: -1 },
    { names: [] },
    { names: [""] },
    { names: [null] },
  ])
    assert.throws(() =>
      mapTextSymbols(fixture(0x1000), fixture(0x2000), [{ ...symbol, ...changed }]),
    );
  assert.throws(() => mapTextSymbols(fixture(0x1000), fixture(0x2000), []));
});
