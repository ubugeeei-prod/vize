/** Preserve the complete partial packet even when retention audit refuses qualification. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  archiveEvidence,
  auditRetainedCampaign,
  type RetentionAudit,
} from "./cache-campaign-archive.ts";
import { parseCampaignPlan } from "./cache-campaign-schema.ts";
import { archivePreservedCaches } from "./retained-cache-lifecycle.ts";
import { preserveBuildNative } from "./preserve-build-native.ts";
const root = resolve("evidence"),
  measurements = join(root, "measurements");
const plan = parseCampaignPlan(
  JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
);
let preservationError: string | null = null;
for (const preserve of [archivePreservedCaches, preserveBuildNative]) {
  try {
    preserve(root);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    preservationError = [preservationError, message].filter((value) => value !== null).join("; ");
    writeFileSync(
      join(root, "preserved-cache-archive-error.json"),
      JSON.stringify({ status: "HOLD", error: preservationError }) + "\n",
    );
  }
}
let audit: RetentionAudit;
try {
  audit = existsSync(measurements)
    ? auditRetainedCampaign(measurements, plan)
    : {
        status: "HOLD",
        manifests: 0,
        rawCalls: 0,
        errors: ["campaign did not produce measurement witnesses"],
      };
} catch (error: unknown) {
  audit = {
    status: "HOLD",
    manifests: 0,
    rawCalls: 0,
    errors: [`retained audit failed: ${error instanceof Error ? error.message : String(error)}`],
  };
}
if (preservationError !== null) {
  audit.status = "HOLD";
  audit.errors.push(preservationError);
}
writeFileSync(join(root, "retention-audit.json"), JSON.stringify(audit, null, 2) + "\n");
archiveEvidence(root, "cache-campaign-evidence.tgz");
if (audit.status !== "PASS") process.exitCode = 1;
