import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import {
  verifyPrPerformanceBuildPair,
  verifyPrPerformanceBuildReceipt,
} from "../tools/benchmarks/scripts/pr-performance-build.ts";
const [baseSource, headSource] = process.argv.slice(2);
assert.ok(
  baseSource &&
    headSource &&
    /^[a-f0-9]{40}$/.test(baseSource) &&
    /^[a-f0-9]{40}$/.test(headSource),
);
for (const [side, sourceSha] of [
  ["base", baseSource],
  ["head", headSource],
]) {
  assert.equal(readFileSync(`evidence/${side}-source.txt`, "utf8").trim(), sourceSha);
  const receipt: unknown = verifyPrPerformanceBuildReceipt(`evidence/build/${side}.json`, {
    role: side,
    sourceSha,
  });
  assert.ok(
    receipt !== null &&
      typeof receipt === "object" &&
      "binary" in receipt &&
      typeof receipt.binary === "string",
  );
  writeFileSync(`evidence/${side}-binary.txt`, receipt.binary + "\n");
}
writeFileSync(
  "evidence/normal-build-pair.json",
  JSON.stringify(
    verifyPrPerformanceBuildPair("evidence/build/base.json", "evidence/build/head.json"),
    null,
    2,
  ) + "\n",
);
