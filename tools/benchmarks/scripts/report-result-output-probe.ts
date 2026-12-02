import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";

type Row = { result?: unknown; outputs?: Record<string, unknown> };
const raw = JSON.parse(String(process.env.NEEDS_JSON)) as Record<string, Row>;
const expected = ["all-skipped", "cancel-peer", "happy", "one-failure", "skipped-call"];
const files = ["inner", "envelope", "probe"].map((name) => `.github/workflows/report-result-output-${name}.yml`);
const observed: Record<string, unknown> = {
  schema: "vize.workflow-results-output-experiment",
  source: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  node: process.version,
  workflowSha256: Object.fromEntries(files.map((file) => [file, createHash("sha256").update(readFileSync(file)).digest("hex")])),
  needs: raw,
};
const output = "report-result-output-observation.json";
writeFileSync(output, JSON.stringify(observed, null, 2) + "\n");

// This probe keeps a fixed expected presence/result policy. It never accepts a
// successful final matrix cell as proof that all cells succeeded.
function accepts(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Row;
  if (!Object.hasOwn(row, "result") || row.result !== "success") return false;
  const fields = row.outputs;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return false;
  return [
    ["inner-result", "success"],
    ["build-result", "success"],
    ["optional-result", "skipped"],
  ].every(([key, wanted]) => Object.hasOwn(fields, key) && fields[key] === wanted);
}

assert.deepEqual(Object.keys(raw).sort(), expected);
assert.equal(accepts(raw.happy), true, "success and legitimate optional skip survive both boundaries");
for (const key of expected.filter((key) => key !== "happy"))
  assert.equal(accepts(raw[key]), false, `${key} must fail closed`);

const mutations: unknown[] = [null, undefined, [], {}, { result: "success" }, { ...raw.happy, outputs: {} }];
for (const result of ["failure", "cancelled", "skipped", "", "unknown"])
  mutations.push({ ...raw.happy, result });
for (const key of ["inner-result", "build-result", "optional-result"])
  for (const state of [undefined, "failure", "cancelled", "", "unknown"]) {
    const row = structuredClone(raw.happy);
    if (state === undefined) delete row.outputs![key]; else row.outputs![key] = state;
    mutations.push(row);
  }
for (const row of mutations) assert.equal(accepts(row), false);
observed.decisions = Object.fromEntries(expected.map((key) => [key, accepts(raw[key])]));
observed.rejectedMutations = mutations.length;
writeFileSync(output, JSON.stringify(observed, null, 2) + "\n");

const lines = [
  "# Nested reusable workflow result-output experiment", "",
  "The failure/cancellation jobs in this measurement-only workflow are deliberate negative controls. The whole workflow is expected to remain red; the observe job must succeed.", "",
  "| Case | Caller result | Inner result output | Build result output | Last cell outcome output | Accepted |",
  "| --- | --- | --- | --- | --- | --- |",
  ...expected.map((key) => {
    const row = raw[key];
    const fields = row.outputs ?? {};
    return `| ${key} | ${row.result} | ${fields["inner-result"] ?? "(absent)"} | ${fields["build-result"] ?? "(absent)"} | ${fields["misleading-outcome"] ?? "(absent)"} | ${accepts(row)} |`;
  }),
  "", `${mutations.length} missing/invalid/cancelled/failed-output mutations are also rejected.`,
];
writeFileSync("report-result-output-observation.md", lines.join("\n") + "\n");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
console.log(lines.join("\n"));
