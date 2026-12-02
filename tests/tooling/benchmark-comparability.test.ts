import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  diagnosticMismatch,
  publishedRatio,
} from "../../tools/benchmarks/scripts/benchmark-comparability.ts";
import type { BenchmarkSnapshot } from "../../tools/benchmarks/scripts/benchmark-types.ts";
import { renderEngineClassSections } from "../../tools/benchmarks/scripts/compare-tools-report.mjs";
import { formatMs } from "../../tools/benchmarks/scripts/compare-tools.mjs";

const data = JSON.parse(
  readFileSync(
    new URL("../../tools/benchmarks/results/tool-benchmark-latest.json", import.meta.url),
    "utf8",
  ),
) as BenchmarkSnapshot;

test("different diagnostic results withdraw ratios and engine rankings while retaining timings", () => {
  const check = data.surfaces.find((surface) => surface.id === "check")!;
  const changed = structuredClone(check);
  for (const row of changed.variants)
    Object.assign(row.correctness!, { status: 0, diagnosticCount: 0 });
  assert.equal(diagnosticMismatch(changed), false);
  Object.assign(changed.variants[0]!.correctness!, { status: 2, diagnosticCount: 450 });
  assert.equal(publishedRatio(changed), null);
  const rendered = renderEngineClassSections([changed], formatMs).join("\n");
  assert.ok(rendered.includes("Diagnostic mismatch; not comparable"));
  assert.ok(rendered.includes("450 / 2"));
  assert.ok(!rendered.includes("Relative to fastest"));
  for (const row of changed.variants) assert.ok(rendered.includes(formatMs(row.medianMs)));
  assert.equal(
    diagnosticMismatch(data.surfaces.find((surface) => surface.id === "large-check")!),
    false,
  );
});
