import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";

export const sourcePins = Object.freeze({
  mapSource: "185d93d182a4b3eb0ba06accdaac8a3d68fc7a44",
  cliSource: "0ee5f3261e52731974c72257cd541fe80e0d5d2f",
  loader: "59ba3755a6dba2abb1b887eb134e6d8e84e488df",
  bundle: "55be1bf65f890286c95dcb217f791bc0913ee3d0",
  tsrxTree: "d2542b64c3b18f526f5458f310ffb219e4fc250a",
});
export const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
export const blobSha = (bytes) => crypto.createHash("sha1")
  .update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

export function contained(root, file) {
  const relative = path.relative(root, file);
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

export function refuseOverrides(env) {
  for (const [key, value] of Object.entries(env)) {
    if (value && /^(?:NAPI_RS_|VIZE_(?:NATIVE|TEST|CLI|BINARY)|NODE_OPTIONS$|NODE_PATH$|LD_PRELOAD$|DYLD_)/.test(key)) {
      throw new Error(`Public product override is forbidden: ${key}`);
    }
  }
}

export function exactVersion(value) {
  assert.match(value ?? "", /^\d+\.\d+\.\d+$/);
  return value;
}

export function replaceOnce(text, before, after) {
  assert.equal(text.split(before).length, 2, `expected exactly one adaptation: ${before}`);
  return text.replace(before, after);
}

export function publicLoaderTest(bytes) {
  assert.equal(blobSha(bytes), sourcePins.loader);
  let text = bytes.toString("utf8");
  text = replaceOnce(text, 'import vizeTsrxLoader from "./tsrx-loader.ts";',
    'import vizeTsrxLoader from "@vizejs/rspack-plugin/tsrx-loader";');
  text = replaceOnce(text, 'import type { VizeTsrxLoaderOptions } from "../types/index.ts";',
    'type VizeTsrxLoaderOptions = { sourceMap?: boolean };');
  return text;
}

export function publicBundleTest(bytes) {
  assert.equal(blobSha(bytes), sourcePins.bundle);
  let text = bytes.toString("utf8");
  text = replaceOnce(text, 'import "./test/setup.ts";\n', "");
  text = replaceOnce(text,
    'import { packageLoaderAliases, workspaceRoot } from "./test/helpers.ts";',
    'const workspaceRoot = path.resolve(import.meta.dirname, "../../../..");');
  return replaceOnce(text, 'resolveLoader: { alias: packageLoaderAliases },',
    'resolveLoader: { modules: [path.join(workspaceRoot, "node_modules")] },');
}

export function validateInputManifest(manifest, read) {
  assert.equal(manifest.schema, "vize.davinci-public-contract.inputs");
  assert.equal(manifest.version, 1);
  assert.equal(manifest.mapSource, sourcePins.mapSource);
  assert.equal(manifest.cliSource, sourcePins.cliSource);
  assert.equal(manifest.tsrxTree, sourcePins.tsrxTree);
  assert.equal(manifest.files.length, 87);
  assert.equal(new Set(manifest.files.map((entry) => entry.path)).size, 87);
  assert.equal(manifest.files.filter((entry) => entry.path.startsWith("tests/_fixtures/tsrx/")).length, 77);
  for (const entry of manifest.files) {
    assert(!entry.path.includes("..") && !path.isAbsolute(entry.path));
    assert([sourcePins.mapSource, sourcePins.cliSource].includes(entry.source));
    const bytes = read(entry.path);
    assert.equal(bytes.length, entry.bytes, entry.path);
    assert.equal(blobSha(bytes), entry.blob, entry.path);
    assert.equal(sha256(bytes), entry.sha256, entry.path);
  }
}

export function verifyIntegrity(bytes, integrity) {
  assert.equal(typeof integrity, "string");
  const [algorithm, expected] = integrity.split("-");
  assert.equal(algorithm, "sha512", "public packages require SHA-512 registry integrity");
  assert.equal(crypto.createHash(algorithm).update(bytes).digest("base64"), expected);
}
