import assert from "node:assert/strict";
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
import { glyphExamples, observeGlyph, type GlyphRows } from "./glyph-five-case.ts";

export interface GlyphCapture {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  binary: string;
  sha256: string;
  token: string | null;
  rows: GlyphRows;
}

function main() {
  const binary = realpathSync(process.argv[2]!);
  const native = createRequire(import.meta.url)(
    binary,
  ) as typeof import("../../../../npm/native/index.js");
  const report = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  mkdirSync("real");
  mkdirSync("unicode 雪🌸");
  mkdirSync("crlf");
  symlinkSync("real", "symlink", "dir");
  assert.ok(lstatSync("symlink").isSymbolicLink());
  const rows = observeGlyph(glyphExamples(), (input, filename, vueVersion) => {
    writeFileSync(filename, input);
    if (filename.startsWith("symlink/")) {
      assert.equal(
        realpathSync(filename),
        realpathSync(path.join("real", path.basename(filename))),
      );
    }
    const result = native.formatFileSync(readFileSync(filename, "utf8"), {
      filename,
      noConfig: true,
      overrides: { vueVersion, endOfLine: "auto" },
    });
    assert.equal(
      readFileSync(filename, "utf8"),
      input,
      "formatFileSync must leave the input untouched",
    );
    return result;
  });
  const capture: GlyphCapture = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    glibc: report.header.glibcVersionRuntime ?? null,
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
    token: native.getNativeBuildToken(),
    rows,
  };
  writeFileSync("glyph.json", JSON.stringify(capture, null, 2), { flag: "wx" });
}
if (isEntrypoint(import.meta.url)) main();
