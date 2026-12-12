import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { isEntrypoint } from "../../support/command-runtime.ts";
import type { V1ExactCandidateReceiptBundle } from "../../support/compat/v1/exact-candidate.ts";
import type { V1FiveCaseReceiptBundle } from "../../support/compat/v1/five-case-receipts.ts";
import { admitV1Qualification } from "../../support/compat/v1/qualification-admission.ts";
import { buildV1SupportMatrix } from "../../support/compat/v1/support-matrix.ts";

function option(args: readonly string[], name: string): string {
  const index = args.indexOf(name);
  const value = index < 0 ? undefined : args[index + 1];
  assert.ok(value && !value.startsWith("--"), `${name} is required`);
  return value;
}

function positiveInteger(args: readonly string[], name: string): number {
  const raw = option(args, name);
  assert.match(raw, /^[1-9][0-9]*$/u, name);
  const value = Number(raw);
  assert.ok(Number.isSafeInteger(value), `${name} must be a safe integer`);
  return value;
}

function bundles<T>(directory: string): T[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => entry.name)
    .toSorted()
    .map((name) => JSON.parse(readFileSync(path.join(directory, name), "utf8")) as T);
}

function main(args: readonly string[]): void {
  const identity = {
    candidate: option(args, "--candidate"),
    run: positiveInteger(args, "--run"),
    runAttempt: positiveInteger(args, "--run-attempt"),
  };
  assert.match(identity.candidate, /^[0-9a-f]{40}$/u, "exact candidate SHA");
  const admitted = admitV1Qualification(
    buildV1SupportMatrix(),
    identity,
    bundles<V1FiveCaseReceiptBundle>(option(args, "--five-case-bundles")),
    bundles<V1ExactCandidateReceiptBundle>(option(args, "--host-bundles")),
  );
  const output = option(args, "--output");
  mkdirSync(path.dirname(output), { recursive: true });
  // Retain the actual gaps even when the final completeness gate rejects them.
  writeFileSync(output, `${JSON.stringify(admitted, null, 2)}\n`);
  const { admittedCaseSelectors, caseSelectors, completeRequiredRows, requiredRows, blockingGaps } =
    admitted.counts;
  const summary = `five-case ${admittedCaseSelectors}/${caseSelectors}; host ${completeRequiredRows}/${requiredRows}; blocking gaps ${blockingGaps}`;
  console.log(`V1 qualification: ${summary}`);
  if (args.includes("--enforce-complete"))
    assert.equal(admitted.releaseReady, true, `v1 qualification incomplete: ${summary}`);
}

if (isEntrypoint(import.meta.url)) main(process.argv.slice(2));
