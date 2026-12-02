/** Read-only decision controller: actual gate files are mandatory; it never measures. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateDecision, parseDecisionSeries } from "./cache-campaign-decision.ts";
import { readGate } from "./cache-campaign-gates.ts";
import { parseCampaignPlan, sha } from "./cache-campaign-schema.ts";

const [summaryFile, custodyFile, correctnessFile, outputFile, ...extra] = process.argv.slice(2);
assert(
  summaryFile && custodyFile && correctnessFile && outputFile && extra.length === 0,
  "summary.json custody-gate.json correctness-gate.json decision.json",
);
try {
  const plan = parseCampaignPlan(
    JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
  );
  const summary = readFileSync(summaryFile),
    summarySha256 = sha(summary);
  const custody = readGate(custodyFile, "custody", plan),
    correctness = readGate(correctnessFile, "correctness", plan);
  assert(
    custody.evidence.some(
      (entry) => entry.sha256 === summarySha256 && entry.bytes === summary.byteLength,
    ),
    "custody gate does not bind this exact summary packet",
  );
  const result = evaluateDecision(
    plan,
    parseDecisionSeries(JSON.parse(summary.toString("utf8")) as unknown, plan),
    { custody, correctness },
  );
  writeFileSync(resolve(outputFile), `${JSON.stringify({ ...result, summarySha256 }, null, 2)}\n`, {
    flag: "wx",
  });
  process.exitCode = result.status === "PASS" ? 0 : 1;
} catch (error: unknown) {
  writeFileSync(
    resolve(outputFile),
    `${JSON.stringify({ status: "HOLD", reasons: [error instanceof Error ? error.message : String(error)], automaticMergeDecision: false }, null, 2)}\n`,
    { flag: "wx" },
  );
  process.exitCode = 1;
}
