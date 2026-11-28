import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { isUnknownArray, nativeFunction, nativeRecord } from "./observer-types.ts";

const require = createRequire(
  new URL("./node_modules/@vizejs/vite-plugin/package.json", import.meta.url),
);
const loaded: unknown = require("@vizejs/native");
const native = nativeRecord(loaded);
const token: unknown = nativeFunction(native.getNativeBuildToken)();
assert.ok(token === null || typeof token === "string");
const counts = {
  classifyCalls: 0,
  compileCalls: 0,
  compileFiles: 0,
  resolvePathCalls: 0,
  resolvePathAbsoluteCalls: 0,
  token,
};
const ids = new Map<string, string>();
const classify = nativeFunction(native.classifyVitePluginRequest);
native.classifyVitePluginRequest = function (id: string) {
  counts.classifyCalls++;
  const result: unknown = classify(id);
  const value = JSON.stringify(result);
  assert.equal(typeof value, "string");
  if (ids.has(id) && ids.get(id) !== value) throw Error("unstable classification");
  ids.set(id, value);
  return result;
};
for (const key of Object.keys(native)) {
  if (!key.startsWith("compileSfc") || typeof native[key] !== "function") continue;
  const fn = nativeFunction(native[key]);
  native[key] = function (this: unknown, input: unknown, ...args: unknown[]) {
    counts.compileCalls++;
    counts.compileFiles += isUnknownArray(input) ? input.length : 1;
    return fn.call(this, input, ...args);
  };
}
const pathVectors = new Map<string, unknown>();
const resolvePath = nativeFunction(native.resolveViteVuePath);
native.resolveViteVuePath = function (...args: unknown[]) {
  counts.resolvePathCalls++;
  assert.ok(typeof args[1] === "string");
  const request = args[1];
  if (request.startsWith("/") && !request.startsWith("/@fs/")) counts.resolvePathAbsoluteCalls++;
  const result: unknown = resolvePath(...args);
  assert.ok(result === null || typeof result === "string");
  const key = JSON.stringify(args);
  if (pathVectors.has(key) && pathVectors.get(key) !== result)
    throw Error("unstable native path result");
  pathVectors.set(key, result);
  return result;
};
const receipt = process.env.P1_REQUEST_RECEIPT;
assert.ok(receipt, "observer requires an explicit receipt path");
process.on("exit", () =>
  writeFileSync(receipt + ".paths.json", JSON.stringify([...pathVectors], null, 2) + "\n"),
);
process.on("exit", () =>
  writeFileSync(
    receipt,
    JSON.stringify(
      {
        ...counts,
        uniqueClassifications: ids.size,
        classificationDigest: createHash("sha256")
          .update(JSON.stringify([...ids].sort(([a], [b]) => a.localeCompare(b, "en"))))
          .digest("hex"),
      },
      null,
      2,
    ) + "\n",
  ),
);
process.on("exit", () =>
  writeFileSync(
    receipt + ".classifications.json",
    JSON.stringify(
      [...ids]
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([id, facts]) => {
          const parsed: unknown = JSON.parse(facts);
          return { id, facts: parsed };
        }),
      null,
      2,
    ) + "\n",
  ),
);
