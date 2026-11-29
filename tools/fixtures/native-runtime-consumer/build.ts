import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildNativeApplication } from "@vizejs/native-runtime/build";

const before = process.env.NODE_ENV;
const result = await buildNativeApplication();
assert.equal(
  process.env.NODE_ENV,
  before,
  "An installed offline build preserves its caller's environment.",
);
const require = createRequire(import.meta.url);
const loaded = Object.keys(require.cache).filter(
  (file) => file.endsWith(".node") && path.basename(file).startsWith("vize-"),
);
assert.equal(loaded.length, 1, "The installed application must load one normal native provider.");
writeFileSync(
  "application-build.json",
  JSON.stringify({ ...result, loadedNativeImage: loaded[0] }, null, 2) + "\n",
);
console.log(JSON.stringify(result));
