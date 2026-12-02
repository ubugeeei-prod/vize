/** Reauthenticate source/build/native/full-packet/cache custody after every scheduled call. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { archiveFileList, auditRetainedCampaign } from "./cache-campaign-archive.ts";
import { encoded, object, parseCampaignPlan, sha } from "./cache-campaign-schema.ts";
import { verifyPrPerformanceBuildPair } from "../tools/benchmarks/scripts/pr-performance-build.ts";
import type { GateEvidence, GateReceipt } from "./cache-campaign-gates.ts";
import { verifyPreflightCustody } from "./verify-preflight-custody.ts";
import { verifyRawCommand } from "./verify-owned-command.ts";
import { NORMAL_BUILD_ARGS, normalArtifact } from "./build-normal.ts";
import { strictUtf8 } from "./raw-bytes.ts";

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
  assert(typeof built.sourceRoot === "string");
  object(built.cargoArtifact, "normal Cargo artifact receipt");
  object(built.profile, "normal profile receipt");
  object(built.cargo, "normal Cargo version receipt");
  object(built.compilerEnvironment, "normal compiler environment");
  const prefix = join(root, "build", `${role}.json`);
  const captured = verifyRawCommand(
    root,
    {
      receipt: `${prefix}.process.json`,
      stdout: `${prefix}.stdout.jsonl`,
      stderr: `${prefix}.stderr.txt`,
    },
    ["cargo", ...NORMAL_BUILD_ARGS],
    built.sourceRoot,
    30 * 60_000,
  );
  const actualArtifact = normalArtifact(captured.stdout);
  assert.equal(actualArtifact.executable, built.cargoArtifact.executable);
  assert.equal(actualArtifact.fresh, false);
  assert.deepEqual(actualArtifact.features, built.cargoArtifact.features);
  assert.deepEqual(actualArtifact.profile, built.profile.artifact);
  object(captured.native.environment, "retained actual compiler environment");
  for (const [key, value] of Object.entries(built.compilerEnvironment))
    assert.equal(captured.native.environment[key] ?? null, value);
  const cargoVersion = verifyRawCommand(
    root,
    {
      receipt: `${prefix}.cargo-version.process.json`,
      stdout: `${prefix}.cargo-version.stdout`,
      stderr: `${prefix}.cargo-version.stderr`,
    },
    ["cargo", "--version"],
    built.sourceRoot,
    10_000,
  );
  const rustcVersion = verifyRawCommand(
    root,
    {
      receipt: `${prefix}.rustc-version.process.json`,
      stdout: `${prefix}.rustc-version.stdout`,
      stderr: `${prefix}.rustc-version.stderr`,
    },
    [
      typeof built.compilerEnvironment.RUSTC === "string"
        ? built.compilerEnvironment.RUSTC
        : "rustc",
      "-Vv",
    ],
    built.sourceRoot,
    10_000,
  );
  assert.equal(strictUtf8(cargoVersion.stdout).trim(), built.cargo.version);
  assert.equal(strictUtf8(rustcVersion.stdout).trim(), built.rustc);
  const observed: unknown = JSON.parse(readFileSync(`${prefix}.observed-native.json`, "utf8"));
  object(observed, "observed actual native copy");
  object(observed.retained, "observed ELF bytes");
  const observedPath = join(root, "build/native", role);
  assert.equal(observed.retained.path, observedPath);
  const observedBytes = readFileSync(observedPath);
  assert.equal(sha(observedBytes), observed.retained.sha256);
  assert.equal(observedBytes.length, observed.retained.bytes);
  assert.equal(observed.retained.sha256, built.binarySha256);
  assert.equal(observed.retained.bytes, built.binaryBytes);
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
  ...archiveFileList(join(root, "build")).map((file) => `build/${file}`),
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
