import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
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
for (const file of readdirSync(new URL("dist/", root)).filter((file) => file.endsWith(".d.mts"))) {
  const contents = readFileSync(new URL(`dist/${file}`, root), "utf8");
  assert(!/\bdeclare\s+global\b/u.test(contents), `Dependency globals cannot be bundled: ${file}`);
  assert(!/node_modules\//u.test(contents), `Dependency declarations cannot be inlined: ${file}`);
  assert(
    !/(?:from\s+|import\s*(?:\(\s*)?)["']vite-plus(?:["'/])/u.test(contents),
    `Public native lifecycle types cannot expose the complete toolchain: ${file}`,
  );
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
