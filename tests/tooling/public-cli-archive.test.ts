// Public acceptance unpacks the published Linux CLI archive: `vize` alone in
// older releases, and `vize` with the `vize-tools` and `vize-lsp` executables
// it starts from the `vize-lsp` split on.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";

import { unpackPublicArchive } from "../performance/support/warm-type-backed-public-archives.ts";

/** A gzip'd ustar archive of regular files, as `tar -czf` writes on the release runner. */
function tarball(members: readonly (readonly [string, number])[]): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, mode] of members) {
    const data = Buffer.from(`${name} executable\n`);
    const header = Buffer.alloc(512);
    header.write(name, 0, "utf8");
    header.write(`${mode.toString(8).padStart(7, "0")}\0`, 100, "ascii");
    header.write("0000000\0", 108, "ascii");
    header.write("0000000\0", 116, "ascii");
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, "ascii");
    header.write("00000000000\0", 136, "ascii");
    header.write("        ", 148, "ascii");
    header.write("0", 156, "ascii");
    header.write("ustar\0", 257, "ascii");
    header.write("00", 263, "ascii");
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}

function unpack(members: readonly (readonly [string, number])[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vize-public-cli-"));
  const archive = path.join(dir, "vize.tar.gz");
  fs.writeFileSync(archive, tarball(members));
  try {
    const audit = unpackPublicArchive("tar", archive, path.join(dir, "installed"));
    const installed = fs.readdirSync(path.join(dir, "installed")).toSorted();
    return { names: audit.members.map((member) => member.path), installed };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a split release installs vize with the executables it starts, vize first", () => {
  assert.deepEqual(
    unpack([
      ["vize-tools", 0o755],
      ["vize", 0o755],
      ["vize-lsp", 0o755],
    ]),
    {
      names: ["vize", "vize-tools", "vize-lsp"],
      installed: ["archive-audit.json", "vize", "vize-lsp", "vize-tools"],
    },
  );
});

test("an older release installs vize alone", () => {
  assert.deepEqual(unpack([["vize", 0o755]]), {
    names: ["vize"],
    installed: ["archive-audit.json", "vize"],
  });
});

test("unknown, missing or non-executable members are refused", () => {
  assert.throws(
    () =>
      unpack([
        ["vize", 0o755],
        ["install.sh", 0o755],
      ]),
    /unexpected archive member/,
  );
  assert.throws(() => unpack([["vize-lsp", 0o755]]), /archive must contain vize/);
  assert.throws(
    () =>
      unpack([
        ["vize", 0o755],
        ["vize-lsp", 0o644],
      ]),
    /vize-lsp must be executable/,
  );
});
