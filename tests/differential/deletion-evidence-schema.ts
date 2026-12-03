import assert from "node:assert/strict";
import fs from "node:fs";
import { bundleFiles, bundleTiers, type Tier } from "./bundle.ts";

export interface SourceRun extends Record<string, unknown> {
  id: number;
  run_attempt: number;
  head_sha: string;
  status: string;
  conclusion: string | null;
  path: string;
  event: string;
  created_at: string;
}

export type TierRuns = Partial<Record<Tier, number>>;
export interface SnapshotIdentity {
  day: string;
  sourceRevision: string;
  policySha256: string;
  registrySha256: string;
  runs: TierRuns;
  runAttempts: TierRuns;
}
export interface BundleInventoryEntry {
  tier: Tier;
  product: string;
  pack: string;
  files: Record<string, string>;
}
export interface BundleCheckpoint extends SnapshotIdentity {
  bundle: string;
  bundleInventory: BundleInventoryEntry[];
}
export interface LegacyFileReference {
  manifest: string;
  result: string;
}
export interface LegacyCheckpoint extends SnapshotIdentity {
  tiers: Partial<Record<Tier, Record<string, LegacyFileReference>>>;
}
export interface EvidencePair {
  loaded: unknown;
  report: unknown;
}
export interface EvidencePacks {
  packs: Record<string, EvidencePair>;
}
export interface LoadedDeletionSnapshot extends SnapshotIdentity {
  tiers: Partial<Record<Tier, Record<string, EvidencePair | EvidencePacks>>>;
}

export function jsonRecord(value: unknown, label: string): Record<string, unknown> {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`,
  );
  return value as Record<string, unknown>;
}
export function jsonArray(value: unknown, label: string): unknown[] {
  assert(Array.isArray(value), `${label} must be an array`);
  return value as unknown[];
}
export function jsonText(value: unknown, label: string): string {
  assert(typeof value === "string", `${label} must be a string`);
  return value;
}
export function positiveInteger(value: unknown, label: string): number {
  assert(
    typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    `${label} must be a positive integer`,
  );
  return value;
}
export function readUnknownJson(file: string): unknown {
  const value: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  return value;
}
export function isTier(value: unknown): value is Tier {
  return value === "T1" || value === "T2";
}

export function sourceRunFromUnknown(value: unknown): SourceRun {
  const run = jsonRecord(value, "source run");
  assert(
    typeof run.conclusion === "string" || run.conclusion === null,
    "source run conclusion required",
  );
  const head = jsonText(run.head_sha, "source run SHA"),
    created = jsonText(run.created_at, "source run creation time");
  assert.match(head, /^[0-9a-f]{40}$/);
  assert.equal(
    new Date(created).toISOString().replace(/\.000Z$/, "Z"),
    created,
    "source run UTC creation time required",
  );
  return {
    ...run,
    id: positiveInteger(run.id, "original source run ID"),
    run_attempt: positiveInteger(run.run_attempt, "source run attempt"),
    head_sha: head,
    status: jsonText(run.status, "source run status"),
    conclusion: run.conclusion,
    path: jsonText(run.path, "source run workflow path"),
    event: jsonText(run.event, "source run event"),
    created_at: created,
  };
}

function runMap(value: unknown, label: string): TierRuns {
  if (value === undefined) return {};
  const entries = jsonRecord(value, label),
    result: TierRuns = {};
  for (const [tier, id] of Object.entries(entries)) {
    assert(isTier(tier), `${label}: unknown tier`);
    result[tier] = positiveInteger(id, label);
  }
  return result;
}

function inventoryFromUnknown(value: unknown): BundleInventoryEntry[] {
  return jsonArray(value, "checkpoint inventory").map((value) => {
    const entry = jsonRecord(value, "checkpoint inventory entry");
    assert.deepEqual(
      Object.keys(entry).sort(),
      ["files", "pack", "product", "tier"],
      "checkpoint inventory fields are closed",
    );
    assert(isTier(entry.tier), "checkpoint inventory tier required");
    const rawFiles = jsonRecord(entry.files, "checkpoint file digests"),
      files: Record<string, string> = {};
    assert.deepEqual(
      Object.keys(rawFiles).sort(),
      [...bundleFiles].sort(),
      "checkpoint files must be complete",
    );
    for (const name of bundleFiles) {
      const digest = jsonText(rawFiles[name], "checkpoint file digest");
      assert.match(digest, /^[0-9a-f]{64}$/);
      files[name] = digest;
    }
    return {
      tier: entry.tier,
      product: jsonText(entry.product, "checkpoint product"),
      pack: jsonText(entry.pack, "checkpoint pack"),
      files,
    };
  });
}

export function checkpointFromUnknown(value: unknown): BundleCheckpoint | LegacyCheckpoint {
  const raw = jsonRecord(value, "checkpoint");
  const identity: SnapshotIdentity = {
    day: jsonText(raw.day, "checkpoint day"),
    sourceRevision: jsonText(raw.sourceRevision, "checkpoint source revision"),
    policySha256: jsonText(raw.policySha256, "checkpoint policy digest"),
    registrySha256: jsonText(raw.registrySha256, "checkpoint registry digest"),
    runs: runMap(raw.runs, "checkpoint run ID"),
    runAttempts: runMap(raw.runAttempts, "checkpoint run attempt"),
  };
  assert.match(identity.day, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(identity.sourceRevision, /^[0-9a-f]{40}$/);
  for (const digest of [identity.policySha256, identity.registrySha256])
    assert.match(digest, /^[0-9a-f]{64}$/);
  if (raw.bundle !== undefined) {
    assert(raw.tiers === undefined, "a checkpoint cannot mix bundle and legacy evidence");
    return {
      ...identity,
      bundle: jsonText(raw.bundle, "checkpoint bundle"),
      bundleInventory: inventoryFromUnknown(raw.bundleInventory),
    };
  }
  const rawTiers = raw.tiers === undefined ? {} : jsonRecord(raw.tiers, "legacy evidence tiers");
  const tiers: LegacyCheckpoint["tiers"] = {};
  for (const tier of Object.keys(rawTiers)) assert(isTier(tier), "unknown legacy evidence tier");
  for (const tier of bundleTiers) {
    if (rawTiers[tier] === undefined) continue;
    const products = jsonRecord(rawTiers[tier], "legacy evidence products"),
      references: Record<string, LegacyFileReference> = {};
    for (const [product, value] of Object.entries(products)) {
      const reference = jsonRecord(value, "legacy evidence reference");
      references[product] = {
        manifest: jsonText(reference.manifest, "legacy manifest path"),
        result: jsonText(reference.result, "legacy result path"),
      };
    }
    tiers[tier] = references;
  }
  return { ...identity, tiers };
}
