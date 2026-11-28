import type {} from "node:fs";
// This reproduces the existing counter/selected Vize binding preload. It never
// overrides Oxlint's native module or installs a global NAPI/WASI override.
const fs = require("node:fs") as typeof import("node:fs");
const nativeModule = require("node:module") as typeof import("node:module");
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
interface NativeOptions {
  filename: string;
  enabledRules: string[];
}
interface Binding {
  getNativeBuildToken(): string;
  lintPatinaSfc(source: string, options: NativeOptions): unknown;
}
const needed = (name: string): string => {
  const value = process.env[name];
  assert.ok(value, `${name} is required`);
  return value;
};
const image = fs.realpathSync(needed("VIZE_BALANCED_IMAGE"));
const receipt = JSON.parse(fs.readFileSync(needed("VIZE_BALANCED_RECEIPT"), "utf8")) as {
  identity: { token: string };
};
const rawBinding = require(image) as Binding;
const actualToken = rawBinding.getNativeBuildToken();
assert.equal(actualToken, receipt.identity.token);
const descriptors = Object.getOwnPropertyDescriptors(rawBinding);
const lint = rawBinding.lintPatinaSfc;
let calls = 0;
const files = new Set<string>();
const rules = new Set<string>();
const guardSource = process.env.VIZE_BALANCED_PREFLIGHT_SOURCE;
const expectedNames: unknown = guardSource
  ? JSON.parse(fs.readFileSync(needed("VIZE_BALANCED_PREFLIGHT_FILENAMES"), "utf8"))
  : null;
if (guardSource)
  assert.ok(
    Array.isArray(expectedNames) &&
      expectedNames.length === 1000 &&
      expectedNames.every((name: unknown) => typeof name === "string") &&
      new Set(expectedNames).size === 1000,
  );
const expectedFiles = guardSource ? new Set(expectedNames as string[]) : null;
if (guardSource)
  fs.appendFileSync(
    needed("VIZE_BALANCED_PREFLIGHT_IDENTITIES"),
    JSON.stringify({
      pid: process.pid,
      image,
      token: actualToken,
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      wrapper: fs.realpathSync(needed("VIZE_BALANCED_NATIVE_WRAPPER")),
    }) + "\n",
  );
assert.ok(descriptors.lintPatinaSfc);
descriptors.lintPatinaSfc.value = function (this: unknown, source: string, options: NativeOptions) {
  if (guardSource) {
    assert.ok(
      expectedFiles?.has(options.filename),
      "native filename is outside the exact frozen original set",
    );
    const expected = fs.readFileSync(guardSource, "utf8");
    assert.equal(source, expected, "native input differs from the frozen corpus");
    assert.equal(
      fs.readFileSync(options.filename, "utf8"),
      expected,
      "original native filename/source custody changed",
    );
  }
  calls++;
  files.add(options.filename);
  rules.add(JSON.stringify(options.enabledRules));
  return Reflect.apply(lint, this, [source, options]);
};
const binding = Object.create(Object.getPrototypeOf(rawBinding), descriptors) as Binding;
const counters = process.env.VIZE_BALANCED_COUNTERS;
if (counters)
  process.on("exit", () =>
    fs.appendFileSync(
      counters,
      JSON.stringify({ pid: process.pid, calls, files: files.size, rules: [...rules] }) + "\n",
    ),
  );
const wrapper = fs.realpathSync(needed("VIZE_BALANCED_NATIVE_WRAPPER"));
const loaded = new nativeModule.Module(wrapper);
loaded.filename = wrapper;
loaded.loaded = true;
loaded.exports = binding;
require.cache[wrapper] = loaded;
