/** Reauthenticate source/build/native/full-packet/cache custody after every scheduled call. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { archiveFileList, auditRetainedCampaign } from "./cache-campaign-archive.ts";
import { encoded, object, parseCampaignPlan, sha } from "./cache-campaign-schema.ts";
import { verifyPrPerformanceBuildPair } from "../tools/benchmarks/scripts/pr-performance-build.ts";
import type { GateEvidence, GateReceipt } from "./cache-campaign-gates.ts";
import { verifyPreflightCustody } from "./verify-preflight-custody.ts";

const root = resolve("../evidence"),
  measurements = join(root, "measurements");
const plan = parseCampaignPlan(
  JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
);
const pair: unknown = verifyPrPerformanceBuildPair(
  join(root, "build/base.json"),
  join(root, "build/head.json"),
);
object(pair, "actual normal build pair");
object(pair.base, "base build");
object(pair.head, "head build");
assert.equal(pair.base.sourceSha, plan.baseSource);
assert.equal(pair.head.sourceSha, plan.headSource);
const source: unknown = JSON.parse(
  readFileSync(join(root, "source-composition-final.json"), "utf8"),
);
object(source, "final actual source custody");
object(source.base, "final base");
object(source.head, "final head");
assert.equal(source.verified, true);
assert.equal(source.base.source, plan.baseSource);
assert.equal(source.head.source, plan.headSource);
assert.equal(source.base.tree, pair.base.treeSha);
assert.equal(source.head.tree, pair.head.treeSha);
const normal: unknown = JSON.parse(
  readFileSync(join(measurements, "normal-binaries.json"), "utf8"),
);
const preflight = verifyPreflightCustody(root, plan);
writeFileSync(
  join(root, "preflight-custody-audit.json"),
  `${JSON.stringify(preflight, null, 2)}\n`,
  { flag: "wx" },
);
assert(Array.isArray(normal) && normal.length === 3);
for (const role of ["base", "head"] as const) {
  const selected: unknown[] = normal.filter((value: unknown) => {
    object(value, "normal image");
    return value.label === role;
  });
  assert.equal(selected.length, 1);
  const image = selected[0];
  object(image, "retained normal image");
  const built: Record<string, unknown> = role === "base" ? pair.base : pair.head;
  assert.equal(image.path, realpathSync(String(built.binary)));
  assert.equal(image.sha256, built.binarySha256);
  assert.equal(image.bytes, built.binaryBytes);
  const preflightImage = preflight.binaryImages.find((value) => value.label === role);
  assert(preflightImage);
  assert.equal(preflightImage.path, realpathSync(String(built.binary)));
  assert.equal(preflightImage.sha256, built.binarySha256);
  assert.equal(preflightImage.bytes, built.binaryBytes);
}
const audit = auditRetainedCampaign(measurements, plan);
writeFileSync(join(root, "custody-audit.json"), `${JSON.stringify(audit, null, 2)}\n`, {
  flag: "wx",
});
assert.equal(audit.status, "PASS", audit.errors.join("\n"));
assert.equal(audit.rawCalls, 1828);
assert.equal(audit.manifests, 3656);
const evidence: GateEvidence[] = [];
for (const file of [
  "build/base.json",
  "build/head.json",
  "build/base.json.stdout.jsonl",
  "build/head.json.stdout.jsonl",
  "source-composition-verified.json",
  "source-composition-final.json",
  "custody-audit.json",
  "preflight-custody-audit.json",
  ...archiveFileList(join(root, "preflight-native")).map((file) => `preflight-native/${file}`),
  ...archiveFileList(join(root, "preflight")).map((file) => `preflight/${file}`),
  ...archiveFileList(measurements).map((file) => `measurements/${file}`),
]) {
  const path = join(root, file),
    stat = lstatSync(path);
  assert(stat.isFile() && !stat.isSymbolicLink());
  const bytes = readFileSync(path);
  evidence.push({ path: realpathSync(path), bytes: bytes.length, sha256: sha(bytes) });
}
const gate: GateReceipt = {
  schema: 1,
  gate: "custody",
  status: "PASS",
  campaign: plan.id,
  baseSource: plan.baseSource,
  headSource: plan.headSource,
  planCanonicalSha256: sha(encoded(plan)),
  evidence,
};
writeFileSync(join(root, "custody-gate.json"), `${JSON.stringify(gate, null, 2)}\n`, {
  flag: "wx",
});
