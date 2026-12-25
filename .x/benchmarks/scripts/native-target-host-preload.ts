/** Select only Vize's provider through its ordinary loader; restore the override before Vite imports Rolldown. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { hash } from "./native-target-host-common.ts";
import { resultSnapshot, type NativeCall } from "./native-target-host-observed.ts";
import type { SourceBuild } from "./imported-props-types.ts";

const manifest = process.env.NATIVE_TARGET_PROVIDER;
assert(manifest);
const selected = JSON.parse(fs.readFileSync(manifest, "utf8")) as Pick<
  SourceBuild,
  "sha" | "token" | "image" | "imageSha256"
>;
assert(selected.image && path.isAbsolute(selected.image));
assert.match(selected.sha, /^[0-9a-f]{40}$/u);
assert.match(selected.token, /^[0-9a-f]{32}$/u);
const require = createRequire(path.join(process.cwd(), "package.json"));
const old = process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
process.env.NAPI_RS_NATIVE_LIBRARY_PATH = selected.image;
let native: Record<string, unknown>;
try {
  native = require("@vizejs/native") as Record<string, unknown>;
} finally {
  if (old === undefined) delete process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
  else process.env.NAPI_RS_NATIVE_LIBRARY_PATH = old;
}
const token = native.getNativeBuildToken;
assert.equal(typeof token, "function");
assert.equal(Reflect.apply(token as (...args: unknown[]) => unknown, native, []), selected.token);

const receipt = process.env.NATIVE_TARGET_OBSERVE;
if (receipt) {
  const calls: NativeCall[] = [];
  for (const name of ["compileSfc", "compileSfcBatchWithResults", "compileSfcBatchForTargets"]) {
    const compile = native[name];
    assert.equal(typeof compile, "function");
    native[name] = (...args: unknown[]) => {
      const input = structuredClone(args);
      const result = Reflect.apply(compile as (...values: unknown[]) => unknown, native, args);
      calls.push({
        phase: Reflect.get(globalThis, Symbol.for("vize.native-target-host.phase")) ?? "build",
        api: name,
        files: Array.isArray(input[0]) ? input[0].length : 1,
        input,
        result: resultSnapshot(name, result),
      });
      return result;
    };
  }
  process.on("exit", () =>
    fs.writeFileSync(
      receipt,
      JSON.stringify({
        source: selected.sha,
        token: selected.token,
        imageSha256: hash(fs.readFileSync(selected.image!)),
        calls,
      }) + "\n",
    ),
  );
}
