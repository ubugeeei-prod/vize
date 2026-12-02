// Bridge the existing runner bundles into the deletion audit. Recording a
// checkpoint grants no native or stability credit: the audit still verifies
// every pack, product adapter and original Actions run independently.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  bundleFiles,
  bundleTiers,
  copyBundle,
  readBundles,
  type BundleEntry,
  type Tier,
} from "./bundle.ts";
import { deletionProducts } from "./deletion-readiness.mjs";
import { loadProductManifest, sha256 } from "./harness.mjs";
import {
  checkpointFromUnknown,
  isTier,
  jsonArray,
  jsonRecord,
  positiveInteger,
  readUnknownJson,
  sourceRunFromUnknown,
  type BundleCheckpoint,
  type BundleInventoryEntry,
  type EvidencePair,
  type LoadedDeletionSnapshot,
} from "./deletion-evidence-schema.ts";

export function verifyDeletionSourceRun(
  value: unknown,
  expected: {
    id: number;
    tier: Tier;
    sourceRevision: string;
    day: string;
    runAttempt?: number;
    scheduledOnly?: boolean;
  },
): boolean {
  try {
    const run = sourceRunFromUnknown(value);
    return (
      isTier(expected.tier) &&
      Number.isSafeInteger(expected.id) &&
      expected.id > 0 &&
      Number.isSafeInteger(expected.runAttempt) &&
      (expected.runAttempt ?? 0) > 0 &&
      run.id === expected.id &&
      run.head_sha === expected.sourceRevision &&
      run.status === "completed" &&
      run.conclusion === "success" &&
      run.run_attempt === expected.runAttempt &&
      run.created_at?.slice(0, 10) === expected.day &&
      (expected.tier === "T1"
        ? run.path === ".github/workflows/check.yml" && run.event === "merge_group"
        : run.path === ".github/workflows/real-project-matrix.yml" &&
          (expected.scheduledOnly
            ? run.event === "schedule"
            : ["schedule", "workflow_dispatch"].includes(run.event)))
    );
  } catch {
    return false;
  }
}

export function withinEvidence(evidenceDir: string, relativePath: string): string {
  assert(
    typeof relativePath === "string" && !path.isAbsolute(relativePath),
    "relative evidence path required",
  );
  const resolved = path.resolve(evidenceDir, relativePath);
  const relative = path.relative(evidenceDir, resolved);
  assert(
    relative && !relative.startsWith("..") && !path.isAbsolute(relative),
    "evidence path leaves bundle",
  );
  const real = fs.realpathSync(resolved);
  const realRelative = path.relative(fs.realpathSync(evidenceDir), real);
  assert(
    realRelative && !realRelative.startsWith("..") && !path.isAbsolute(realRelative),
    "evidence path leaves bundle",
  );
  return real;
}

function refuseLinks(directory: string): void {
  for (const child of fs.readdirSync(directory, { withFileTypes: true })) {
    assert(!child.isSymbolicLink(), "deletion evidence cannot follow symbolic links");
    const file = path.join(directory, child.name);
    if (child.isDirectory()) refuseLinks(file);
    else assert(child.isFile(), "deletion evidence must contain ordinary files");
  }
}

function inventory(entries: BundleEntry[]): BundleInventoryEntry[] {
  return entries.map((entry) => {
    const files: Record<string, string> = {};
    for (const name of bundleFiles)
      files[name] = sha256(fs.readFileSync(path.join(entry.dir, name)));
    return {
      tier: entry.tier,
      product: entry.product,
      pack: entry.pack,
      files,
    };
  });
}

export function loadDeletionSnapshot(value: unknown, evidenceDir: string): LoadedDeletionSnapshot {
  const snapshot = checkpointFromUnknown(value);
  const tiers: LoadedDeletionSnapshot["tiers"] = {};
  if ("bundle" in snapshot) {
    const checkpoint = path.dirname(snapshot.bundle);
    for (const [name, digest] of [
      ["policy.json", snapshot.policySha256],
      ["registry.json", snapshot.registrySha256],
    ] as const) {
      assert.equal(
        sha256(fs.readFileSync(withinEvidence(evidenceDir, path.join(checkpoint, name)))),
        digest,
        "checkpoint scope bytes drifted",
      );
    }
    const directory = withinEvidence(evidenceDir, snapshot.bundle);
    refuseLinks(directory);
    const entries = readBundles([directory]);
    assert(entries.length > 0, "the deletion checkpoint bundle is empty");
    assert.deepEqual(
      inventory(entries),
      snapshot.bundleInventory,
      "deletion checkpoint inventory drifted",
    );
    for (const entry of entries) {
      assert.equal(
        entry.sourceRevision,
        snapshot.sourceRevision,
        "checkpoint source revision drifted",
      );
      assert(deletionProducts.includes(entry.product), "unknown deletion product");
      positiveInteger(
        snapshot.runs[entry.tier],
        "every bundled tier requires its original source run",
      );
      positiveInteger(
        snapshot.runAttempts[entry.tier],
        "every bundled tier requires its original run attempt",
      );
      const products = (tiers[entry.tier] ??= {});
      const product = (products[entry.product] ??= { packs: {} });
      assert("packs" in product);
      product.packs[entry.pack] = {
        loaded: entry.loaded,
        report: entry.report,
      };
    }
  } else {
    for (const tier of bundleTiers) {
      const products: Record<string, EvidencePair> = {};
      tiers[tier] = products;
      for (const product of Object.keys(snapshot.tiers[tier] ?? {}))
        assert(deletionProducts.includes(product), "unknown deletion product");
      for (const product of deletionProducts) {
        const item = snapshot.tiers[tier]?.[product];
        if (!item) continue;
        const loaded = loadProductManifest(withinEvidence(evidenceDir, item.manifest), product);
        const report = readUnknownJson(withinEvidence(evidenceDir, item.result));
        products[product] = { loaded, report };
      }
    }
  }
  return { ...snapshot, tiers };
}

export function writeDeletionCheckpoint(options: {
  tier: Tier;
  entries: BundleEntry[];
  sourceRun: unknown;
  policyBytes: Buffer;
  registryBytes: Buffer;
  out: string;
}): BundleCheckpoint {
  const { tier, entries, policyBytes, registryBytes, out } = options;
  const sourceRun = sourceRunFromUnknown(options.sourceRun);
  assert(isTier(tier), "checkpoint tier required");
  assert(entries.length > 0, "no product runner evidence was found");
  assert(Number.isSafeInteger(sourceRun.id) && sourceRun.id > 0, "original source run ID required");
  assert(
    Number.isSafeInteger(sourceRun.run_attempt) && sourceRun.run_attempt > 0,
    "source run attempt required",
  );
  assert.match(sourceRun.head_sha ?? "", /^[0-9a-f]{40}$/);
  assert.equal(sourceRun.status, "completed", "source execution must have completed");
  const expectedPath =
    tier === "T1" ? ".github/workflows/check.yml" : ".github/workflows/real-project-matrix.yml";
  assert.equal(sourceRun.path, expectedPath, "original product execution workflow required");
  assert(
    (tier === "T1" ? ["merge_group"] : ["schedule", "workflow_dispatch"]).includes(sourceRun.event),
    "source run event is not deletion evidence",
  );
  assert.equal(
    new Date(sourceRun.created_at).toISOString().replace(/\.000Z$/, "Z"),
    sourceRun.created_at,
    "source run UTC creation time required",
  );
  for (const entry of entries) {
    assert.equal(entry.tier, tier, "a checkpoint records exactly one observed tier");
    assert.equal(
      entry.sourceRevision,
      sourceRun.head_sha,
      "product bundle source must match the original run",
    );
    assert(deletionProducts.includes(entry.product), "unknown deletion product");
  }
  const policyValue: unknown = JSON.parse(policyBytes.toString("utf8"));
  const policy = jsonRecord(policyValue, "source policy");
  assert.equal(policy.schema, "vize.deletion-readiness.policy");
  assert.equal(policy.version, 1);
  const registryValue: unknown = JSON.parse(registryBytes.toString("utf8"));
  const registry = jsonRecord(registryValue, "source registry");
  jsonArray(registry.projects, "source project registry");
  const bundle = "bundle";
  assert(!fs.existsSync(out), "checkpoint output must be fresh");
  fs.mkdirSync(out, { recursive: true });
  copyBundle(entries, path.join(out, bundle));
  const copied = readBundles([path.join(out, bundle)]);
  const bundleInventory = inventory(entries);
  assert.deepEqual(inventory(copied), bundleInventory, "checkpoint must copy original bytes");
  const snapshot: BundleCheckpoint = {
    day: sourceRun.created_at.slice(0, 10),
    sourceRevision: sourceRun.head_sha,
    policySha256: sha256(policyBytes),
    registrySha256: sha256(registryBytes),
    runs: { [tier]: sourceRun.id },
    runAttempts: { [tier]: sourceRun.run_attempt },
    bundle,
    bundleInventory,
  };
  for (const [name, value] of Object.entries({
    "checkpoint.json": snapshot,
    "source-run.json": sourceRun,
    "history.json": {
      schema: "vize.deletion-readiness.history",
      version: 1,
      observations: tier === "T2" && sourceRun.event === "schedule" ? [snapshot] : [],
    },
  }))
    fs.writeFileSync(path.join(out, name), `${JSON.stringify(value, null, 2)}\n`);
  fs.writeFileSync(path.join(out, "policy.json"), policyBytes);
  fs.writeFileSync(path.join(out, "registry.json"), registryBytes);
  return snapshot;
}

function main() {
  const [tier, runFile, bundleDir, output] = process.argv.slice(2);
  assert(
    (tier === "T1" || tier === "T2") && runFile && bundleDir && output,
    "usage: deletion-evidence.ts TIER SOURCE_RUN_JSON BUNDLE_DIR OUT",
  );
  const sourceRun = sourceRunFromUnknown(readUnknownJson(runFile));
  const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 10_000,
  }).trim();
  assert.equal(
    sourceRevision,
    sourceRun.head_sha,
    "policy and registry must come from the observed source checkout",
  );
  const snapshot = writeDeletionCheckpoint({
    tier,
    entries: readBundles([bundleDir]),
    sourceRun,
    policyBytes: fs.readFileSync("docs/davinci/plan/deletion-readiness-policy.json"),
    registryBytes: fs.readFileSync("tests/_fixtures/vue-ecosystem-fixtures.json"),
    out: path.resolve(output),
  });
  process.stdout.write(
    `Recorded ${tier} checkpoint from source run ${sourceRun.id}/${sourceRun.run_attempt} at ${snapshot.sourceRevision}; grants no deletion or stability credit.\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
