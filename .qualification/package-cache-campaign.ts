/** Preserve the complete partial packet even when retention audit refuses qualification. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  archiveEvidence,
  auditRetainedCampaign,
  type RetentionAudit,
} from "./cache-campaign-archive.ts";
import { parseCampaignPlan } from "./cache-campaign-schema.ts";
const root = resolve("evidence"),
  measurements = join(root, "measurements");
const plan = parseCampaignPlan(
  JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
);
const audit: RetentionAudit = existsSync(measurements)
  ? auditRetainedCampaign(measurements, plan)
  : {
      status: "HOLD",
      manifests: 0,
      rawCalls: 0,
      errors: ["campaign did not produce measurement witnesses"],
    };
writeFileSync(join(root, "retention-audit.json"), JSON.stringify(audit, null, 2) + "\n");
archiveEvidence(root, "cache-campaign-evidence.tgz");
if (audit.status !== "PASS") process.exitCode = 1;
