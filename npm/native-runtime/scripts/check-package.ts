import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = new URL("../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  exports: Record<string, string | { types: string; import: string }>;
};
const entries: { file: string; bytes: number; gzipBytes: number }[] = [];
for (const target of Object.values(manifest.exports)) {
  for (const file of typeof target === "string" ? [target] : Object.values(target)) {
    assert.ok(statSync(new URL(file, root)).isFile(), `Missing published entry: ${file}`);
    if (!file.endsWith(".mjs")) continue;
    const contents = readFileSync(new URL(file, root));
    const gzipBytes = gzipSync(contents, { level: 9 }).byteLength;
    assert.ok(gzipBytes <= 24 * 1024, `Runtime entry exceeds 24 KiB gzip: ${file}`);
    entries.push({ file, bytes: contents.byteLength, gzipBytes });
  }
}
for (const file of [
  "ios/Package.swift",
  "ios/Sources/NativeHostViewController.swift",
  "ios/Sources/NativeBootstrap.swift",
  "ios/PacketTests/NativeBootstrapTests.swift",
  "resources/index.html",
]) {
  assert.ok(statSync(new URL(file, root)).isFile(), `Missing installed iOS payload: ${file}`);
}
const receipt = JSON.parse(readFileSync(new URL("dist/sfc-build.json", root), "utf8")) as {
  compilerBuildToken: string;
  sources: { file: string; sha256: string }[];
};
assert.match(receipt.compilerBuildToken, /^[a-f0-9]{32}$/);
assert.equal(receipt.sources.length, 3);
console.log(
  JSON.stringify({
    format: "vize.native-runtime.package-size",
    formatVersion: 1,
    directory: fileURLToPath(root),
    entries,
    primitives: receipt,
  }),
);
