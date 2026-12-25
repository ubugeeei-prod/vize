import assert from "node:assert/strict";
import { test } from "node:test";

import { scanConsumerMigrationSurfaces } from "../../../.x/support/compat/next/lib/consumer-migration-scan.ts";

type StageAliasRow = readonly [relPath: string, mode: "source" | "test", sites: number];

const expressionRows = [
  ["compiler/legacy/atelier_core/src/steps/expression.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/collector.rs", "source", 2],
  ["compiler/legacy/atelier_core/src/steps/expression/inline_handler.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/inline_handler.rs", "test", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/nesting.rs", "source", 2],
  ["compiler/legacy/atelier_core/src/steps/expression/parse_checks.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/prefix.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/reparse.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/retained_rewrite.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/rewrite.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/splice.rs", "source", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/splice.rs", "test", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/tests.rs", "test", 1],
  ["compiler/legacy/atelier_core/src/steps/expression/typescript.rs", "source", 1],
] satisfies readonly StageAliasRow[];

function compiler() {
  const scan = scanConsumerMigrationSurfaces();
  const consumer = scan.consumers.find((candidate) => candidate.id === "compiler");
  assert.ok(consumer);
  return consumer;
}

void test("Atelier core expression transform steps import L0 through the preferred name", () => {
  const rows = compiler().fileRows;

  for (const [relPath, mode, sites] of expressionRows) {
    const row = rows.find((candidate) => candidate.relPath === relPath && candidate.mode === mode);
    assert.ok(row, `${relPath} (${mode})`);
    assert.equal(row.surfaceCounts.l0, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_shared_lib, sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_carton ?? 0, 0, relPath);
  }

  const compatRows = rows
    .filter((row) => row.relPath.startsWith("compiler/legacy/atelier_core/src/steps/expression"))
    .filter((row) => (row.surfaceNameCounts.l0.vize_carton ?? 0) > 0)
    .map((row) => `${row.relPath}:${row.mode}`);
  assert.deepEqual(compatRows, []);
});
