import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
const [baseSource, headSource] = process.argv.slice(2);
assert.ok(
  baseSource &&
    headSource &&
    /^[a-f0-9]{40}$/.test(baseSource) &&
    /^[a-f0-9]{40}$/.test(headSource),
);
const base = record(JSON.parse(readFileSync("evidence/base-release.json", "utf8")) as unknown);
const head = record(JSON.parse(readFileSync("evidence/head-release.json", "utf8")) as unknown);
assert.equal(base.source, baseSource);
assert.equal(head.source, headSource);
assert.notEqual(base.target, head.target);
for (const receipt of [base, head]) {
  assert.equal(receipt.targetStartedEmpty, true);
  assert.equal(typeof receipt.binary, "string");
  const binary = receipt.binary as string;
  assert.equal(receipt.sha256, createHash("sha256").update(readFileSync(binary)).digest("hex"));
  assert.equal(receipt.bytes, statSync(binary).size);
}
for (const field of [
  "command",
  "releaseProfileSource",
  "artifactProfile",
  "features",
  "compilerEnvironment",
])
  assert.deepEqual(base[field], head[field], field);
assert.ok(typeof base.bytes === "number" && typeof head.bytes === "number");
const result = {
  baseBytes: base.bytes,
  headBytes: head.bytes,
  deltaBytes: head.bytes - base.bytes,
  ratio: head.bytes / base.bytes,
  noGrowth: head.bytes <= base.bytes,
};
writeFileSync("evidence/summary.json", JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
assert.equal(result.noGrowth, true, "release CLI payload must not grow");
