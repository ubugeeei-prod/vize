import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  contained, exactVersion, publicBundleTest, publicLoaderTest,
  refuseOverrides, replaceOnce, validateInputManifest, verifyIntegrity,
} from "./contract.mjs";

const directory = import.meta.dirname;
const manifest = JSON.parse(fs.readFileSync(path.join(directory, "inputs.json"), "utf8"));
const read = (relative) => fs.readFileSync(path.join(directory, "fixtures", relative));
const loader = read("npm/builder/rspack/src/loader/tsrx-loader.test.ts");
const bundle = read("npm/builder/rspack/src/tsrx.test.ts");

test("every original fixture byte and complete 77-member TSRX input set is retained", () => {
  validateInputManifest(manifest, read);
  assert.throws(() => validateInputManifest({ ...manifest, files: manifest.files.slice(1) }, read));
  assert.throws(() => validateInputManifest(manifest, (relative) =>
    Buffer.concat([read(relative), Buffer.from("changed")])));
  const changed = structuredClone(manifest);
  changed.files[0].sha256 = "0".repeat(64);
  assert.throws(() => validateInputManifest(changed, read));
});

test("public loader adaptation changes imports and erased types only", () => {
  const publicText = publicLoaderTest(loader);
  const originalTests = loader.toString().slice(loader.indexOf("const filename"));
  assert.equal(publicText.slice(publicText.indexOf("const filename")), originalTests);
  assert(publicText.includes('from "@vizejs/rspack-plugin/tsrx-loader"'));
  assert.throws(() => publicLoaderTest(Buffer.from(publicText)));
});

test("public bundle adaptation keeps all three original behavioral oracles", () => {
  const publicText = publicBundleTest(bundle);
  const originalTests = bundle.toString().slice(bundle.indexOf('void test("rspack:'));
  assert.equal(publicText.slice(publicText.indexOf('void test("rspack:')), originalTests);
  assert(publicText.includes('modules: [path.join(workspaceRoot, "node_modules")]'));
  assert(!publicText.includes("test/setup.ts"));
  assert(!publicText.includes("packageLoaderAliases"));
  assert.throws(() => publicBundleTest(Buffer.concat([bundle, Buffer.from("\n")])));
});

test("adaptations refuse missing and repeated ownership anchors", () => {
  assert.throws(() => replaceOnce("", "anchor", "replacement"));
  assert.throws(() => replaceOnce("anchor anchor", "anchor", "replacement"));
});

test("public binary and module environment overrides cannot enter the consumer", () => {
  for (const key of ["NODE_OPTIONS", "NODE_PATH", "NAPI_RS_NATIVE_LIBRARY_PATH",
    "NAPI_RS_FORCE_WASI", "VIZE_NATIVE_BINDING", "VIZE_TEST_NATIVE", "VIZE_CLI_PATH",
    "LD_PRELOAD", "DYLD_LIBRARY_PATH"]) {
    assert.throws(() => refuseOverrides({ [key]: "/workspace/binding.node" }), key);
  }
  refuseOverrides({ CI: "true", PATH: "/usr/bin", NODE_OPTIONS: "" });
});

test("only exact public release versions are admitted", () => {
  assert.equal(exactVersion("0.840.0"), "0.840.0");
  for (const value of [undefined, "latest", "^0.840.0", "file:../local", "0.840.0-beta.1"])
    assert.throws(() => exactVersion(value));
});

test("archive integrity is checked against registry SHA-512 rather than a claimed hash", () => {
  const bytes = Buffer.from("public archive");
  const integrity = "sha512-BStukevLRtAYYNoqIJsnqc7Pb5OV6uDLnUpDmLHt3fxKW58SFRHXIc5xdKXnEUGj5+6jmc9nrGVTFJkMb1P0Tw==";
  verifyIntegrity(bytes, integrity);
  assert.throws(() => verifyIntegrity(Buffer.from("changed archive"), integrity));
  assert.throws(() => verifyIntegrity(bytes, "sha1-claimed"));
});

test("native package ownership rejects prefix lookalikes, root and parent escapes", () => {
  assert(contained("/fresh/node_modules/pkg", "/fresh/node_modules/pkg/binding.node"));
  assert(!contained("/fresh/node_modules/pkg", "/fresh/node_modules/pkg-local/binding.node"));
  assert(!contained("/fresh/node_modules/pkg", "/fresh/node_modules/pkg"));
  assert(!contained("/fresh/node_modules/pkg", "/fresh/binding.node"));
});
