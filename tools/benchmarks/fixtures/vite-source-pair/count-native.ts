// Preload: counts the native compile calls and the files they compile, readable as globalThis.__nativeCompiles
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import assert from "node:assert/strict";
import { compileFiles, isUnknownArray, nativeFunction, nativeRecord } from "./observer-types.ts";

const pluginManifest = realpathSync(
  join(process.cwd(), "node_modules/@vizejs/vite-plugin/package.json"),
);
const loaded: unknown = createRequire(pluginManifest)("@vizejs/native");
const native = nativeRecord(loaded);
const counts = { calls: 0, files: 0 };
globalThis.__nativeCompiles = counts;
globalThis.__nativeCompilePackets = [];
for (const name of Object.keys(native)) {
  if (!name.startsWith("compileSfc") || typeof native[name] !== "function") continue;
  const original = nativeFunction(native[name]);
  native[name] = function countedCompile(this: unknown, input: unknown, ...rest: unknown[]) {
    counts.calls++;
    counts.files += isUnknownArray(input) ? input.length : 1;
    const argsJson = JSON.stringify([input, ...rest]);
    assert.equal(typeof argsJson, "string");
    globalThis.__nativeCompilePackets?.push({
      method: name,
      argsJson,
      files: compileFiles(input, rest[0]),
    });
    return original.call(this, input, ...rest);
  };
}
