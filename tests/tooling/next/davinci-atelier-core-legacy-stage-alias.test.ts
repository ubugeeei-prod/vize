import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { scanConsumerMigrationSurfaces } from "../../../.x/support/compat/next/lib/consumer-migration-scan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
type StageAliasRow = readonly [relPath: string, mode: "source" | "test", sites: number];

const legacyRows = [
  ["compiler/legacy/atelier_core/src/steps/legacy.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/legacy_filters.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/legacy/tests.rs", "test", 8],
] satisfies readonly StageAliasRow[];

function compiler() {
  const scan = scanConsumerMigrationSurfaces();
  const consumer = scan.consumers.find((candidate) => candidate.id === "compiler");
  assert.ok(consumer);
  return consumer;
}

void test("Atelier core legacy steps import L0 through the preferred name", () => {
  const rows = compiler().fileRows;

  for (const [relPath, mode, sites] of legacyRows) {
    const row = rows.find((candidate) => candidate.relPath === relPath && candidate.mode === mode);
    assert.ok(row, `${relPath} (${mode})`);
    assert.equal(row.surfaceCounts.l0, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_shared_lib, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_carton ?? 0, 0, relPath);

    const source = fs.readFileSync(path.join(repoRoot, relPath), "utf8");
    assert.doesNotMatch(source, /\bvize_carton\b/u, relPath);
  }

  const compatRows = rows
    .filter((row) => row.relPath.startsWith("compiler/legacy/atelier_core/src/steps/legacy"))
    .filter((row) => (row.surfaceNameCounts.l0.vize_carton ?? 0) > 0)
    .map((row) => `${row.relPath}:${row.mode}`);
  assert.deepEqual(compatRows, []);
});
