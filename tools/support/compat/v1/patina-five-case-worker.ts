import assert from "node:assert/strict";
import { nativeLibc } from "./native-libc.ts";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { isEntrypoint } from "../../command-runtime.ts";
import { observePatina, type PatinaRows } from "./patina-five-case.ts";

export interface PatinaCapture {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  muslLoader?: string;
  binary: string;
  sha256: string;
  token: string | null;
  rows: PatinaRows;
}

function main() {
  const binary = realpathSync(process.argv[2]!);
  const native = createRequire(path.resolve("package.json"))(
    binary,
  ) as typeof import("../../../../npm/native/index.js");
  mkdirSync("real");
  mkdirSync("unicode 雪🌸");
  mkdirSync("crlf");
  symlinkSync("real", "symlink", "dir");
  assert.ok(lstatSync("symlink").isSymbolicLink());
  const rows = observePatina((input, options) => {
    const { filename } = options;
    writeFileSync(filename, input);
    if (filename.startsWith("symlink/")) {
      assert.equal(
        realpathSync(filename),
        realpathSync(path.join("real", path.basename(filename))),
      );
    }
    const result = native.lintPatinaSfc(readFileSync(filename, "utf8"), options);
    assert.equal(
      readFileSync(filename, "utf8"),
      input,
      "lintPatinaSfc must leave the input untouched",
    );
    return result;
  });
  const capture: PatinaCapture = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    ...nativeLibc(),
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
    token: native.getNativeBuildToken(),
    rows,
  };
  writeFileSync("patina.json", JSON.stringify(capture, null, 2), { flag: "wx" });
}
if (isEntrypoint(import.meta.url)) main();
