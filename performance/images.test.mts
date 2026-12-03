import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { sha256 } from "../tools/guards.mts";
import { centralEntries, imagePayload, stagingOutputPath } from "./images.mts";
import type { ImageIdentity } from "./protocol.mts";

function archive(method = 8) {
  const bytes = Buffer.alloc(128, 17); Buffer.from("7f454c46020101", "hex").copy(bytes); bytes[18] = 62; bytes[19] = 0;
  const name = Buffer.from("build/binaries/D-B-native"), data = method === 8 ? deflateRawSync(bytes) : bytes;
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(method, 8); local.writeUInt16LE(name.length, 26);
  const prefix = Buffer.concat([local, name, data]), central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(method, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(bytes.length, 24); central.writeUInt16LE(name.length, 28);
  const directory = Buffer.concat([central, name]), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(prefix.length, 16);
  const zip = Buffer.concat([prefix, directory, end]);
  const image: ImageIdentity = { id: "D-B-native", source: "6".repeat(40), relative_path: "binaries/D-B-native", bytes: bytes.length,
    sha256: sha256(bytes), header64_hex: bytes.subarray(0, 64).toString("hex"), artifact_id: 1, member_path: name.toString() };
  const read = (offset: number, length: number) => { assert.ok(offset >= 0 && length >= 0 && offset + length <= zip.length); return zip.subarray(offset, offset + length); };
  return { zip, image, read, bytes, prefix, directory };
}
function first(value: ReturnType<typeof archive>) {
  const entries = centralEntries(value.zip, 0, value.zip.length, value.read), entry = entries[0]; assert.ok(entry); return entry;
}
test("staging decodes only the exact pinned ELF member from stored and deflated ordinary ZIPs", () => {
  for (const method of [0, 8]) { const value = archive(method); assert.deepEqual(imagePayload(first(value), value.image, value.read), value.bytes); }
});
test("central inventory requires full terminal record, complete census and exact directory boundaries", () => {
  const truncated = archive(); truncated.zip.fill(0, truncated.zip.length - 22, truncated.zip.length - 18);
  assert.throws(() => first(truncated), /end record/u);
  const count = archive(); count.zip.writeUInt16LE(2, count.zip.length - 12); assert.throws(() => first(count), /census/u);
  const boundary = archive(); boundary.zip.writeUInt32LE(boundary.prefix.length + 1, boundary.zip.length - 6); assert.throws(() => first(boundary), /bounds/u);
});
test("local and central names, flags, compression, and image bytes must all agree", () => {
  const renamed = archive(); renamed.zip[30] = 88; assert.throws(() => imagePayload(first(renamed), renamed.image, renamed.read), /exact name/u);
  const flags = archive(); flags.zip.writeUInt16LE(1, 6); assert.throws(() => imagePayload(first(flags), flags.image, flags.read), /flags/u);
  const wrong = archive(); assert.throws(() => imagePayload(first(wrong), { ...wrong.image, sha256: "0".repeat(64) }, wrong.read), /full ELF64/u);
  assert.throws(() => imagePayload(first(wrong), { ...wrong.image, member_path: "../probe" }, wrong.read), /exact authenticated/u);
});
test("ZIP64, multi-disk, encrypted and expansion-size substitutions are refused", () => {
  const multi = archive(); multi.zip.writeUInt16LE(1, multi.zip.length - 18); assert.throws(() => first(multi), /single-disk/u);
  const wide = archive(); wide.zip.writeUInt32LE(0xffffffff, wide.prefix.length + 20); assert.throws(() => first(wide), /ZIP64/u);
  const encrypted = archive(); encrypted.zip.writeUInt16LE(1, encrypted.prefix.length + 8); assert.throws(() => imagePayload(first(encrypted), encrypted.image, encrypted.read), /unencrypted/u);
  const expansion = archive(); const entry = first(expansion); assert.throws(() => imagePayload({ ...entry, bytes: 64 }, { ...expansion.image, bytes: 64 }, expansion.read));
});
test("fresh staging paths require a canonical existing parent outside immutable archives", () => {
  assert.equal(stagingOutputPath("/tmp/new-images", "/immutable/archives", "/tmp"), "/tmp/new-images");
  assert.throws(() => stagingOutputPath("/tmp/alias/new-images", "/immutable/archives", "/immutable/archives"), /alias traversal/u);
  assert.throws(() => stagingOutputPath("/immutable/archives/new-images", "/immutable/archives", "/immutable/archives"), /must not mutate/u);
  assert.throws(() => stagingOutputPath("relative/images", "/immutable/archives", "/tmp"), /absolute/u);
});
