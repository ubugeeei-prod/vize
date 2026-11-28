import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileImage } from "../../../../support/release/native-runtime/custody.ts";
import { json, output, repository, source } from "./common.ts";

assert.equal(process.platform, "darwin");
assert(["arm64", "x64"].includes(process.arch));
const target = process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
const directory = path.join(output, "application-native");
const receiptFile = path.join(directory, `build-receipt.${target}.json`);
const receipt = json<{
  schema: string;
  source: string;
  releaseVersion: string;
  rustTarget: string;
  nodeFile: string;
  bytes: number;
  sha256: string;
  nativeBuildToken: string;
}>(receiptFile);
assert.equal(receipt.schema, "vize.nativeBuildReceipt.v1");
assert.equal(receipt.source, source());
assert.equal(
  receipt.releaseVersion,
  json<{ version: string }>(path.join(repository, "npm/native/package.json")).version,
);
assert.equal(receipt.rustTarget, target);
assert.equal(receipt.nodeFile, `vize-vitrine.darwin-${process.arch}.node`);
assert.match(receipt.nativeBuildToken, /^[a-f0-9]{32}$/);
const image = path.join(directory, receipt.nodeFile);
assert.deepEqual(fileImage(image), { bytes: receipt.bytes, sha256: receipt.sha256 });
assert(readFileSync(image).includes(Buffer.from(receipt.nativeBuildToken)));
const normalImage = path.join(repository, "npm/native", receipt.nodeFile);
copyFileSync(image, normalImage);
const require = createRequire(path.join(repository, "npm/native/package.json"));
const native = require("./index.js") as { getNativeBuildToken(): string };
assert.equal(native.getNativeBuildToken(), receipt.nativeBuildToken);
const loaded = Object.keys(require.cache).filter(
  (file) => file.endsWith(".node") && file.includes("vize"),
);
assert.deepEqual(
  loaded.map((file) => realpathSync(file)),
  [realpathSync(normalImage)],
);
const destination = path.join(repository, "npm/native-host-fixture/.build");
mkdirSync(destination, { recursive: true });
writeFileSync(
  path.join(destination, "compiler-build.json"),
  JSON.stringify(receipt, null, 2) + "\n",
);
console.log(JSON.stringify({ role: "application-consumer-compiler", ...receipt }));
