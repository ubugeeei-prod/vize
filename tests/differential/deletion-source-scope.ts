// A caller may register this authority only after authenticating the complete
// source producer. Catalogs supplied by an evidence bundle are not trusted.
import assert from "node:assert/strict";
import { sha256 } from "./sha256.ts";
import { deletionProducts } from "./deletion-readiness.mjs";
import {
  isTier,
  jsonArray,
  jsonRecord,
  jsonText,
  positiveInteger,
} from "./deletion-evidence-schema.ts";
import type { Tier } from "./bundle.ts";

export interface SourcePackScope {
  product: string;
  pack: string;
  manifestSha256: string;
  casePlanSha256: string;
  coordinates: string[];
}
export interface VerifiedSourceScope {
  schema: "vize.deletion-source-scope";
  version: 1;
  sourceRevision: string;
  tier: Tier;
  runId: number;
  runAttempt: number;
  packs: SourcePackScope[];
}

export function sourcePackScope(product: string, pack: string, value: unknown): SourcePackScope {
  assert(deletionProducts.includes(product), "unknown source-scope product");
  assert.match(pack, /^[a-z0-9][a-z0-9-]*$/);
  const loaded = jsonRecord(value, "source-scope manifest");
  const manifestSha256 = jsonText(loaded.manifestSha256, "source manifest digest");
  assert.match(manifestSha256, /^[0-9a-f]{64}$/);
  const coordinates: string[] = [];
  const cases = jsonArray(loaded.cases, "source-scope cases").map((value) => {
    const fixture = jsonRecord(value, "source-scope case");
    const id = jsonText(fixture.id, "source-scope case ID");
    assert(id.startsWith(product + "/"), "source-scope case belongs to another product");
    const targets = jsonArray(fixture.targets, "source-scope targets").map((value) =>
      jsonText(value, "source-scope target"),
    );
    assert(targets.length > 0, "source-scope targets must not be empty");
    for (const target of targets) coordinates.push(JSON.stringify([id, target]));
    return {
      id,
      state: jsonText(fixture.state, "source-scope case state"),
      targets,
      dialectCoverage: fixture.dialectCoverage,
      ...(fixture.projectId === undefined
        ? {}
        : { projectId: jsonText(fixture.projectId, "source-scope project") }),
    };
  });
  assert(cases.length > 0, "source-scope cases must not be empty");
  assert.equal(new Set(coordinates).size, coordinates.length, "duplicate source-scope coordinate");
  return {
    product,
    pack,
    manifestSha256,
    casePlanSha256: sha256(JSON.stringify(cases)),
    coordinates: coordinates.sort(),
  };
}

export function observedSourcePacks(value: unknown, tier: Tier): SourcePackScope[] {
  const snapshot = jsonRecord(value, "source-scope snapshot");
  const tiers = jsonRecord(snapshot.tiers, "source-scope tiers");
  const products = jsonRecord(tiers[tier], "source-scope products");
  const result: SourcePackScope[] = [];
  for (const [product, value] of Object.entries(products)) {
    const entry = jsonRecord(value, "source-scope product");
    const packs =
      entry.packs === undefined ? { legacy: entry } : jsonRecord(entry.packs, "source-scope packs");
    for (const [pack, value] of Object.entries(packs))
      result.push(sourcePackScope(product, pack, jsonRecord(value, "source-scope pack").loaded));
  }
  return result;
}

export function deletionSourceScopeFromUnknown(value: unknown): VerifiedSourceScope {
  const catalog = jsonRecord(value, "trusted canonical source scope");
  assert.equal(catalog.schema, "vize.deletion-source-scope");
  assert.equal(catalog.version, 1);
  assert(isTier(catalog.tier), "source-scope tier required");
  const packs = jsonArray(catalog.packs, "canonical source packs").map((value): SourcePackScope => {
    const pack = jsonRecord(value, "canonical source pack");
    const manifestSha256 = jsonText(pack.manifestSha256, "canonical manifest digest");
    const casePlanSha256 = jsonText(pack.casePlanSha256, "canonical case-plan digest");
    assert.match(manifestSha256, /^[0-9a-f]{64}$/);
    assert.match(casePlanSha256, /^[0-9a-f]{64}$/);
    const coordinates = jsonArray(pack.coordinates, "canonical coordinates").map((value) =>
      jsonText(value, "canonical coordinate"),
    );
    assert(
      coordinates.length > 0 && new Set(coordinates).size === coordinates.length,
      "canonical coordinates must be complete and unique",
    );
    return {
      product: jsonText(pack.product, "canonical product"),
      pack: jsonText(pack.pack, "canonical pack"),
      manifestSha256,
      casePlanSha256,
      coordinates: coordinates.sort(),
    };
  });
  assert.deepEqual(
    [...new Set(packs.map((pack) => pack.product))].sort(),
    [...deletionProducts].sort(),
    "canonical scope must cover every product",
  );
  assert.equal(
    new Set(packs.map((pack) => `${pack.product}/${pack.pack}`)).size,
    packs.length,
    "duplicate canonical pack",
  );
  return {
    schema: "vize.deletion-source-scope",
    version: 1,
    sourceRevision: jsonText(catalog.sourceRevision, "canonical source revision"),
    tier: catalog.tier,
    runId: positiveInteger(catalog.runId, "canonical source run"),
    runAttempt: positiveInteger(catalog.runAttempt, "canonical source attempt"),
    packs,
  };
}

export function assessDeletionSourceScope(
  value: unknown,
  tier: Tier,
  trustedCatalog: unknown,
): string[] {
  try {
    const snapshot = jsonRecord(value, "source-scope snapshot"),
      catalog = deletionSourceScopeFromUnknown(trustedCatalog);
    assert.equal(
      catalog.sourceRevision,
      snapshot.sourceRevision,
      "canonical scope has another source",
    );
    assert.equal(catalog.tier, tier, "canonical scope has another tier");
    assert.equal(
      catalog.runId,
      jsonRecord(snapshot.runs, "source runs")[tier],
      "canonical scope has another run",
    );
    assert.equal(
      catalog.runAttempt,
      jsonRecord(snapshot.runAttempts, "source attempts")[tier],
      "canonical scope has another attempt",
    );
    const observed = new Map(
      observedSourcePacks(snapshot, tier).map((pack) => [`${pack.product}/${pack.pack}`, pack]),
    );
    const blockers: string[] = [];
    for (const expected of catalog.packs) {
      const key = `${expected.product}/${expected.pack}`,
        actual = observed.get(key);
      if (!actual) blockers.push(`missing canonical pack ${key}`);
      else if (JSON.stringify(actual) !== JSON.stringify(expected))
        blockers.push(`canonical pack plan differs: ${key}`);
      observed.delete(key);
    }
    for (const key of observed.keys()) blockers.push(`unplanned source pack ${key}`);
    return blockers;
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}
