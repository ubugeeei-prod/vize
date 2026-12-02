import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import {
  verifyPrPerformanceBuildPair,
  verifyPrPerformanceBuildReceipt,
} from "../tools/benchmarks/scripts/pr-performance-build.ts";
import { parseCampaignPlan } from "./cache-campaign.ts";
const plan = parseCampaignPlan(
  JSON.parse(readFileSync(".qualification/cache-campaign.json", "utf8")) as unknown,
);
verifyPrPerformanceBuildReceipt("../evidence/build/base.json", { sourceSha: plan.baseSource });
verifyPrPerformanceBuildReceipt("../evidence/build/head.json", { sourceSha: plan.headSource });
const expectedBase = readFileSync("../evidence/base-source.txt", "utf8").trim();
const expectedHead = readFileSync("../evidence/head-source.txt", "utf8").trim();
assert.equal(expectedBase, plan.baseSource);
assert.equal(expectedHead, plan.headSource);
writeFileSync(
  "../evidence/normal-build-pair.json",
  JSON.stringify(
    verifyPrPerformanceBuildPair("../evidence/build/base.json", "../evidence/build/head.json"),
    null,
    2,
  ) + "\n",
);
