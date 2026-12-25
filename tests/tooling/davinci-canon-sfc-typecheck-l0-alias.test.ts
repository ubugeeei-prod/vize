import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { scanConsumerMigrationSurfaces } from "../../.x/support/compat/next/lib/consumer-migration-scan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sfcTypecheckRows: [string, number][] = [
  ["typechecker/typechecker/src/sfc_typecheck/analysis.rs", 1],
  ["typechecker/typechecker/src/sfc_typecheck/checks.rs", 1],
  ["typechecker/typechecker/src/sfc_typecheck/runner.rs", 2],
];

function typechecker() {
  const scan = scanConsumerMigrationSurfaces();
  const consumer = scan.consumers.find((candidate) => candidate.id === "typechecker");
  assert.ok(consumer);
  return consumer;
}

void test("Canon SFC type checking imports L0 through the preferred name", () => {
  const rows = typechecker().fileRows;

  for (const [relPath, sites] of sfcTypecheckRows) {
    const row = rows.find(
      (candidate) => candidate.relPath === relPath && candidate.mode === "source",
    );
    assert.ok(row, relPath);
    assert.equal(row.surfaceCounts.l0, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_shared_lib, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_carton ?? 0, 0, relPath);

    const source = fs.readFileSync(path.join(repoRoot, relPath), "utf8");
    assert.doesNotMatch(source, /\bvize_carton\b/u, relPath);
  }
});
