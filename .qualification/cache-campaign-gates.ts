/** Read actual source/plan-bound gate receipts and authenticate every cited evidence byte. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import {
  encoded,
  exactKeys,
  natural,
  object,
  sha,
  type CampaignPlan,
} from "./cache-campaign-schema.ts";

export interface GateEvidence {
  path: string;
  bytes: number;
  sha256: string;
}
export interface GateReceipt {
  schema: 1;
  gate: "custody" | "correctness";
  status: "PASS" | "HOLD";
  campaign: string;
  baseSource: string;
  headSource: string;
  planCanonicalSha256: string;
  evidence: GateEvidence[];
}
export interface VerifiedGate extends GateReceipt {
  verified: true;
  receipt: GateEvidence;
}

export function bindGate(gate: GateReceipt, name: GateReceipt["gate"], plan: CampaignPlan): void {
  assert.equal(gate.gate, name, "wrong decision gate");
  assert.equal(gate.campaign, plan.id, "gate belongs to another campaign");
  assert.equal(gate.baseSource, plan.baseSource, "gate base source differs");
  assert.equal(gate.headSource, plan.headSource, "gate head source differs");
  assert.equal(gate.planCanonicalSha256, sha(encoded(plan)), "gate plan differs");
}

export function readGate(
  file: string,
  name: GateReceipt["gate"],
  plan: CampaignPlan,
): VerifiedGate {
  const path = realpathSync(file),
    bytes = readFileSync(path);
  const value: unknown = JSON.parse(bytes.toString("utf8"));
  object(value, "required gate receipt must be an object");
  exactKeys(
    value,
    [
      "schema",
      "gate",
      "status",
      "campaign",
      "baseSource",
      "headSource",
      "planCanonicalSha256",
      "evidence",
    ],
    "unknown decision gate fields",
  );
  assert.equal(value.schema, 1);
  assert(value.gate === "custody" || value.gate === "correctness");
  assert(value.status === "PASS" || value.status === "HOLD");
  assert(
    typeof value.campaign === "string" &&
      typeof value.baseSource === "string" &&
      typeof value.headSource === "string" &&
      typeof value.planCanonicalSha256 === "string",
  );
  assert(Array.isArray(value.evidence));
  const evidence = value.evidence.map((entry: unknown): GateEvidence => {
    object(entry, "gate evidence must be an object");
    exactKeys(entry, ["path", "bytes", "sha256"], "unknown gate evidence fields");
    assert(typeof entry.path === "string" && entry.path.length > 0);
    natural(entry.bytes, "invalid gate evidence length");
    assert(typeof entry.sha256 === "string" && /^[a-f0-9]{64}$/u.test(entry.sha256));
    const info = lstatSync(entry.path);
    assert(info.isFile() && !info.isSymbolicLink(), "gate evidence must be an actual regular file");
    const content = readFileSync(entry.path);
    assert.equal(content.byteLength, entry.bytes, "gate evidence length changed");
    assert.equal(sha(content), entry.sha256, "gate evidence bytes changed");
    return { path: realpathSync(entry.path), bytes: entry.bytes, sha256: entry.sha256 };
  });
  if (value.status === "PASS")
    assert(evidence.length > 0, "positive gate has no authenticated evidence");
  const gate: VerifiedGate = {
    schema: 1,
    gate: value.gate,
    status: value.status,
    campaign: value.campaign,
    baseSource: value.baseSource,
    headSource: value.headSource,
    planCanonicalSha256: value.planCanonicalSha256,
    evidence,
    verified: true,
    receipt: { path, bytes: bytes.byteLength, sha256: sha(bytes) },
  };
  bindGate(gate, name, plan);
  return gate;
}
