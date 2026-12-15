import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

import { assertPackedMapperExecutable } from "../../tools/support/release/smoke_release_install/content-mapper-launch.ts";

function archive(directory: string, mode: number, executable?: Buffer): string {
  const files: [string, number, Buffer][] = [
    ["package/bin/vize-content-mapper", mode, Buffer.from("#!/bin/sh\n")],
  ];
  if (executable) files.push(["package/bin/vize-content-mapper.exe", 0o644, executable]);
  const blocks = files.flatMap(([name, mode, contents]) => {
    const header = Buffer.alloc(512);
    header.write(name);
    header.write(mode.toString(8).padStart(7, "0"), 100);
    header.write(contents.length.toString(8).padStart(11, "0"), 124);
    header.write("0", 156);
    header.fill(0x20, 148, 156);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
    return [header, contents, Buffer.alloc((512 - (contents.length % 512)) % 512)];
  });
  const file = path.join(directory, "mapper.tgz");
  writeFileSync(file, gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)])));
  return file;
}

// A PE header shape, never executed and never credited as a native host receipt.
function windowsEntry(machine = 0x8664): Buffer {
  const entry = Buffer.alloc(512);
  entry.write("MZ");
  entry.writeUInt32LE(0x80, 0x3c);
  entry.write("PE\0\0", 0x80);
  entry.writeUInt16LE(machine, 0x84);
  entry.writeUInt16LE(1, 0x86);
  entry.writeUInt16LE(0xf0, 0x94);
  entry.writeUInt16LE(0x22, 0x96);
  entry.writeUInt16LE(0x20b, 0x98);
  return entry;
}

test("Unix packs retain executable bits independently of a Windows entry", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-mapper-unix-pack-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const host of ["linux", "darwin"] as const) {
    assert.doesNotThrow(() => assertPackedMapperExecutable(archive(directory, 0o755), host));
    assert.throws(
      () => assertPackedMapperExecutable(archive(directory, 0o644, windowsEntry()), host),
      /hosts cannot execute it/u,
    );
  }
});

test("Windows packs require the native entry rather than Unix mode bits", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-mapper-windows-pack-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const machine of [0x8664, 0xaa64])
    assert.doesNotThrow(() =>
      assertPackedMapperExecutable(archive(directory, 0o644, windowsEntry(machine)), "win32"),
    );
  assert.throws(
    () => assertPackedMapperExecutable(archive(directory, 0o755), "win32"),
    /Windows.*entry/u,
  );
});

test("Windows packs refuse truncated, foreign and DLL entries", (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), "vize-mapper-refused-pack-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const dll = windowsEntry();
  dll.writeUInt16LE(0x2022, 0x96);
  const truncated = windowsEntry().subarray(0, 0x98);
  const highBits = windowsEntry();
  highBits[0] = 0xcd;
  highBits[0x80] = 0xd0;
  for (const entry of [
    Buffer.from("MZ"),
    Buffer.from("#!/bin/sh\n"),
    truncated,
    windowsEntry(0x14c),
    dll,
    highBits,
  ])
    assert.throws(
      () => assertPackedMapperExecutable(archive(directory, 0o755, entry), "win32"),
      /Windows.*entry/u,
    );
});
