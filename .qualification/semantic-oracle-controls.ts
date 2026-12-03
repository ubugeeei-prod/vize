/** Compare the prospective guard against the actual immutable original parser/oracle. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkPacket as prospective } from "./semantic-check.ts";
import {
  CORPUS_PLANT_FILE,
  CORPUS_PLANT_DIAGNOSTICS,
  vizeCorpusPlantMatches,
} from "../tools/benchmarks/scripts/check-gate-plants.mjs";
import { sha } from "./types.ts";
import { object } from "./schema.ts";
assert.equal(
  sha(fs.readFileSync("tools/benchmarks/scripts/pr-performance-observation-check.ts")),
  "47ebd81909aa3b92ff5024f2108e5523b4599bcdcbb72483bba5d7e7e418bc95",
);
const originalModule: unknown = await import(
  pathToFileURL(path.resolve("tools/benchmarks/scripts/pr-performance-observation-check.ts")).href
);
assert(object(originalModule) && typeof originalModule.checkPacket === "function");
const originalFunction = originalModule.checkPacket;
const original = (stdout: string): unknown => Reflect.apply(originalFunction, undefined, [stdout]);
function report(files: unknown[]) {
  let errorCount = 0;
  for (const row of files) {
    assert(
      row && typeof row === "object" && "diagnostics" in row && Array.isArray(row.diagnostics),
    );
    errorCount += row.diagnostics.length;
  }
  return JSON.stringify({ files, fileCount: files.length, errorCount, warningCount: 0 });
}
const baselineRow = { file: "App.vue", diagnostics: [], extra: { retained: "whole row" } };
const baseline = report([baselineRow]);
const planted = { file: CORPUS_PLANT_FILE, diagnostics: CORPUS_PLANT_DIAGNOSTICS };
let cases = 0;
for (const [row, accepted] of [
  [baselineRow, true],
  [{ ...baselineRow, extra: { retained: "changed" } }, false],
  [{ file: "App.vue", diagnostics: [] }, false],
  [{ ...baselineRow, extraUnknown: "new" }, false],
  [{ extra: { retained: "whole row" }, file: "App.vue", diagnostics: [] }, false],
] as const) {
  const candidate = report([row, planted]);
  const before = original(baseline),
    after = original(candidate);
  const nextBefore = prospective(baseline),
    nextAfter = prospective(candidate);
  assert.equal(JSON.stringify(nextBefore), JSON.stringify(before));
  assert.equal(
    JSON.stringify(nextAfter),
    JSON.stringify(after),
    "unknown row fields and key order must survive runtime validation",
  );
  assert.equal(vizeCorpusPlantMatches(before, after), accepted);
  assert.equal(vizeCorpusPlantMatches(nextBefore, nextAfter), accepted);
  cases++;
}
const duplicate = report([
  { file: "App.vue", diagnostics: ["error:1:1 duplicate", "error:1:1 duplicate"], extra: [1, 2] },
]);
assert.equal(JSON.stringify(prospective(duplicate)), JSON.stringify(original(duplicate)));
cases++;
for (const value of [
  null,
  {},
  { files: [], fileCount: 1, errorCount: 0, warningCount: 0 },
  { files: [{ file: 1, diagnostics: [] }], fileCount: 1, errorCount: 0, warningCount: 0 },
  {
    files: [{ file: "App.vue", diagnostics: ["bad severity"] }],
    fileCount: 1,
    errorCount: 0,
    warningCount: 0,
  },
  {
    files: [
      { file: "App.vue", diagnostics: [] },
      { file: "App.vue", diagnostics: [] },
    ],
    fileCount: 2,
    errorCount: 0,
    warningCount: 0,
  },
]) {
  const source = JSON.stringify(value);
  assert.throws(() => original(source));
  assert.throws(() => prospective(source));
  cases++;
}
const out = path.resolve("evidence/semantic-oracle-controls");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(
  path.join(out, "complete.json"),
  JSON.stringify(
    {
      cases,
      actualOriginalParserCompared: true,
      wholeRowsAndPropertyOrderPreserved: true,
      unchangedCorpusPlantOracle: true,
      productInvocations: 0,
      nativeNodeActors: 0,
      rustBuilds: 0,
    },
    null,
    2,
  ) + "\n",
);
console.log(JSON.stringify({ cases, productInvocations: 0, rustBuilds: 0 }));
