import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
function stringField(file: string, key: string): string {
  const value: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert(value !== null && typeof value === "object");
  assert(key in value);
  const field: unknown = Reflect.get(value, key);
  assert.equal(typeof field, "string");
  assert(typeof field === "string");
  return field;
}
const args = [
  stringField("../evidence/build/base.json", "binary"),
  stringField("../evidence/build/head.json", "binary"),
  stringField("../evidence/runtime.json", "backend"),
  stringField("../evidence/runtime.json", "input"),
  resolve("../evidence/measurements"),
];
const result = spawnSync(
  process.execPath,
  [fileURLToPath(new URL("./cache-campaign.ts", import.meta.url)), ...args],
  { stdio: "inherit", env: process.env },
);
assert.equal(result.signal, null);
assert.equal(result.error, undefined);
process.exitCode = result.status ?? 1;
