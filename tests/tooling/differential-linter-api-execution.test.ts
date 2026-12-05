import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildProductObserver } from "../differential/observer-build.ts";
import {
  loadLinterManifest,
  LINTER_OBSERVER,
  runLinterApiPack,
  summarizeLinterAcceptance,
} from "../differential/linter-api.ts";
import { expectedNativeReason } from "../differential/linter-native.ts";
import { renderNativeAcceptanceMarkdown } from "../differential/acceptance-rates.mjs";
import { writeBundleEntry } from "../differential/bundle.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

void test("shared linter corpus retains every complete actual public observation from source-built Rust", (t) => {
  const evidenceDir = path.resolve(
    root,
    process.env.VIZE_LINTER_API_EVIDENCE_DIR ?? "target/differential/linter-api",
  );
  const built = buildProductObserver({
    spec: LINTER_OBSERVER,
    repoRoot: root,
    targetDir: path.resolve(root, process.env.CARGO_TARGET_DIR ?? "target"),
    evidenceDir,
    profile: process.env.CI ? "ci" : "dev",
    offline: !process.env.CI,
  });
  const manifestPath = path.join(root, "tests/_fixtures/differential/linter/manifest.json");
  const report = runLinterApiPack({
    manifestPath,
    repoRoot: root,
    ...built,
  });
  const plannedCases = report.rows.length;
  fs.writeFileSync(path.join(evidenceDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  t.diagnostic(
    `Complete raw public observations, Cargo artifact and build receipt: ${evidenceDir}`,
  );
  const loaded = loadLinterManifest(manifestPath, root);
  const acceptance = summarizeLinterAcceptance(loaded, report, built.receipt);
  const bundleEntry = writeBundleEntry({
    repoRoot: root,
    tier: "T1",
    pack: "api",
    manifestPath,
    loaded,
    report,
    acceptance,
  });
  t.diagnostic(`Differential bundle entry: ${bundleEntry}`);
  assert.deepEqual(
    report.summary,
    {
      plannedCases,
      legacyMatches: plannedCases,
      legacyFailures: 0,
      baselineDrift: 0,
      nativeUnsupported: plannedCases - 29,
      nativeFailures: 0,
      nativeHandled: 29,
      nativeEquivalent: 29,
      pairedComparisons: 29,
    },
    JSON.stringify(report.rows, null, 2),
  );
  const acceptanceArtifact = path.join(evidenceDir, "acceptance.json");
  const markdown = renderNativeAcceptanceMarkdown([acceptance]);
  fs.writeFileSync(acceptanceArtifact, `${JSON.stringify(acceptance, null, 2)}\n`);
  t.diagnostic(markdown);
  t.diagnostic(`Native acceptance: ${acceptanceArtifact}`);
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  assert.deepEqual(acceptance.total, {
    planned: plannedCases,
    nativeHandled: 29,
    nativeEquivalent: 29,
    unsupported: plannedCases - 29,
    legacyBacked: 0,
    unverified: 0,
  });
  const handled = report.rows.filter((row: any) => row.native.state === "completed");
  assert.deepEqual(
    handled.map((row: any) => row.id).sort(),
    loaded.cases
      .filter(
        (fixture: any) =>
          fixture.id.startsWith("linter/component-name/") ||
          [
            "linter/current-api/ref-string-untyped",
            "linter/current-api/ref-string-typed",
            "linter/current-api/slot-compat-vue3",
            "linter/current-api/h3-inline-style-dynamic-binding-5989",
            "linter/current-api/form-label-hidden-input-report-9751",
            "linter/current-api/form-label-hidden-select-control",
            "linter/current-api/form-label-hidden-textarea-control",
            "linter/current-api/form-label-until-found-control",
            "linter/current-api/form-label-bound-hidden-control",
            "linter/current-api/form-label-visible-input-control",
            "linter/current-api/placeholder-label-unrequired-empty-control",
            "linter/current-api/placeholder-label-required-empty-control",
            "linter/current-api/placeholder-label-required-nonempty-report",
            // Fix-history cases the native component-name rule handles (#6881).
            "linter/current-api/h1-definition-name-initialism-filename-6698",
            "linter/current-api/h1-definition-name-single-letter-filename-6698",
            "linter/current-api/h1-definition-name-underscored-uppercase-filename-6698",
            "linter/current-api/h11-name-casing-camel-filename-control-939",
            "linter/current-api/h11-name-casing-components-kebab-control-939",
            "linter/current-api/h11-name-casing-nuxt-app-pages-route-939",
            "linter/current-api/h11-name-casing-nuxt-pages-route-939",
            "linter/current-api/h11-name-casing-nuxt-src-pages-route-939",
          ].includes(fixture.id),
      )
      .map((fixture: any) => fixture.id)
      .sort(),
  );
  for (const row of report.rows) {
    assert.equal(row.native.attempts.length, 2);
    if (row.native.state === "unsupported") {
      const fixture = loaded.cases.find((fixture: any) => fixture.id === row.id);
      assert.deepEqual(row.native.reason, expectedNativeReason(fixture), row.id);
    }
  }
  // PR workers retain their log, while the complete corpus directory is
  // uploaded only by the full worker. Preserve the original four inputs, closed select and plain textarea
  // after every existing whole-pack check, without another command/provider.
  const originalInputIds = [
    "linter/current-api/form-label-hidden-select-control",
    "linter/current-api/form-label-hidden-textarea-control",
    "linter/current-api/form-label-hidden-input-report-9751",
    "linter/current-api/form-label-until-found-control",
    "linter/current-api/form-label-bound-hidden-control",
    "linter/current-api/form-label-visible-input-control",
  ];
  const originalInputRows = report.rows.filter((row: any) => originalInputIds.includes(row.id));
  assert.deepEqual(originalInputRows.map((row: any) => row.id).sort(), originalInputIds.sort());
  t.diagnostic(
    `native-input-label-observer ${JSON.stringify({
      schema: "vize.native-input-label-history-observation",
      version: 1,
      sourceRevision: report.sourceRevision,
      buildReceipt: built.receipt,
      rows: originalInputRows,
    })}`,
  );
  const placeholderIds = [
    "linter/current-api/placeholder-label-unrequired-empty-control",
    "linter/current-api/placeholder-label-required-empty-control",
    "linter/current-api/placeholder-label-required-nonempty-report",
    "linter/current-api/placeholder-label-optgroup-report",
  ];
  const placeholderRows = report.rows.filter((row: { id: string }) =>
    placeholderIds.includes(row.id),
  );
  assert.deepEqual(
    placeholderRows.map((row: { id: string }) => row.id).sort(),
    placeholderIds.sort(),
  );
  t.diagnostic(
    `native-placeholder-label-observer ${JSON.stringify({
      schema: "vize.native-placeholder-label-history-observation",
      version: 1,
      sourceRevision: report.sourceRevision,
      buildReceipt: built.receipt,
      rows: placeholderRows,
    })}`,
  );
});
