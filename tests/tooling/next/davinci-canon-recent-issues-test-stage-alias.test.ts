import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { withoutPathHostReferences } from "../support/davinci-path-host-imports.ts";

import { scanConsumerMigrationSurfaces } from "../../../.x/support/compat/next/lib/consumer-migration-scan.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const recentIssueRows: readonly (readonly [
  relPath: string,
  mode: string,
  sites: number,
  hostSites?: number,
])[] = [
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/directive_anchors.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/directive_values.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_options_index_signature.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/css_side_effect_import.rs",
    "test",
    2,
    1, // The existing real-OS canonicalization call belongs to Carton.
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/diagnostic_normalization.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/external_slot_payloads.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/exact_optional_props.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_prop_regressions/fallthrough_unknown_attrs.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_prop_regressions/generic_emit_guard.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_prop_regressions/global_html_fallthrough_attrs.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_prop_regressions/literal_union_props.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/options_api_bridge_anchors.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/single_required_camel_prop.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/split_script_diagnostic_anchors.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/strict_route_instance_global.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/unmapped_template_fallback.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/ts_extension_substitution.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_key_expressions.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_key_expressions/dialect_baselines.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_instance_props.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_instance_props/type_only.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_instance_props/options_api.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/v_for_source_callbacks.rs",
    "test",
    1,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/global_component_callbacks.rs",
    "test",
    8,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/template_handler_ts7006.rs",
    "test",
    18,
  ],
  [
    "typechecker/typechecker/src/batch/type_checker/tests/recent_issues/component_prop_regressions/wide_props_type_complexity.rs",
    "test",
    1,
  ],
];

function typechecker() {
  const scan = scanConsumerMigrationSurfaces();
  const consumer = scan.consumers.find((candidate) => candidate.id === "typechecker");
  assert.ok(consumer);
  return consumer;
}

void test("Canon recent issue tests import L0 through the preferred name", () => {
  const rows = typechecker().fileRows;

  for (const [relPath, mode, sites, hostSites = 0] of recentIssueRows) {
    const row = rows.find((candidate) => candidate.relPath === relPath && candidate.mode === mode);
    assert.ok(row, `${relPath} (${mode})`);
    assert.equal(row.surfaceCounts.l0, sites - hostSites, relPath);
    assert.equal(row.surfaceCounts.carton ?? 0, hostSites, relPath);
    assert.equal(row.surfaceCounts.l0 + (row.surfaceCounts.carton ?? 0), sites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_shared_lib, sites - hostSites, relPath);
    assert.equal(row.surfaceNameCounts.l0.vize_carton ?? 0, 0, relPath);

    const source = fs.readFileSync(path.join(repoRoot, relPath), "utf8");
    assert.doesNotMatch(withoutPathHostReferences(source, relPath), /\bvize_carton\b/u, relPath);
  }

  const migratedPaths = new Set(recentIssueRows.map(([relPath]) => relPath));
  const compatRows = rows
    .filter((row) => migratedPaths.has(row.relPath))
    .filter((row) => (row.surfaceNameCounts.l0.vize_carton ?? 0) > 0)
    .map((row) => `${row.relPath}:${row.mode}`);
  assert.deepEqual(compatRows, []);
});
