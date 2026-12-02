const dynamicExpressions: Record<string, unknown> = {
  ".github/workflows/pr-source-checks.yml/affected-tooling":
    "${{ fromJSON(needs.pr-source-plan.outputs.affected-tooling-matrix) }}",
  ".github/workflows/pr-source-checks.yml/pr-native-runtime":
    "${{ fromJSON(needs.pr-source-plan.outputs.native-runtime-matrix) }}",
  ".github/workflows/pr-rust-checks.yml/pr-rust-build": {
    lane: "${{ fromJSON(format('[\"clippy\"{0}{1}]', inputs.run-source-contracts && ',\"contracts\"' || '', github.event_name == 'pull_request' && contains(fromJSON(inputs.rust-plan).packages, 'vize_maestro') && ',\"navigation\"' || '')) }}",
  },
  ".github/workflows/pr-rust-differential.yml/differential":
    "${{ fromJSON(inputs.rust-plan).differentialMatrix }}",
  ".github/workflows/pr-rust-products.yml/pr-rust-shard":
    "${{ fromJSON(inputs.rust-plan).testMatrix }}",
  ".github/workflows/pr-rust-products.yml/rust-feature-tests":
    "${{ fromJSON(inputs.rust-plan).featureMatrix }}",
  ".github/workflows/pr-js-checks.yml/pr-js-package-tests":
    "${{ fromJSON(inputs.js-plan).matrix }}",
  ".github/workflows/full-qualification.yml/test-scripts":
    "${{ fromJSON(needs.tooling-plan.outputs.matrix) }}",
  ".github/workflows/01-rust-feature-tests.yml/rust-feature-tests":
    "${{ fromJSON(needs.rust-feature-plan.outputs.matrix) }}",
};
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type {
  QualifiedMatrixValue,
  QualifiedSourceIdentity,
} from "../../../../tests/differential/qualified-source-schema.ts";
import { changedPaths } from "./plan-source-checks.ts";
import { planPrChecks, prCheckOutputs } from "./plan-pr-checks.ts";
import { readCargoMetadata, type CargoMetadata } from "./plan-affected-rust.ts";
import { readJsWorkspace, type JsPackage } from "./plan-affected-js.ts";
import { canonicalCorpusRequired, changedLinks } from "./canonical-corpus-selection.mjs";
import { planToolingTests } from "./plan-tooling-tests.mjs";
import { toolingLeadSteps, toolingShardMatrix, toolingTestFiles } from "./tooling-test-shards.ts";
import { allRustFeatureRows } from "../../ci/rust-feature-tests.ts";
import { nativeSetupCaptureRequired, toolingChecksRequired } from "./native-setup-capture.mjs";
import { nativeSsrCaptureRequired } from "./native-ssr-capture.ts";
import { nativeScopedCaptureRequired } from "./native-scoped-capture.ts";
import { nativeVaporCaptureRequired } from "./native-vapor-capture.mjs";
import { nativeAttributeValues7502CaptureRequired } from "./native-attribute-values-7502-capture.mjs";
import { planProductIntegrations } from "./plan-product-integrations.ts";

export type MatrixCell = Record<string, QualifiedMatrixValue>;
export type CatalogOptions = {
  repoRoot: string;
  identity: QualifiedSourceIdentity;
  retirementFull: boolean;
  releaseQualification: boolean;
  compareRustTestProfile: boolean;
  deletionAudit?: boolean;
  labels?: string[];
  baseRevision?: string;
  cargoMetadata?: CargoMetadata;
  workspace?: JsPackage[];
};

export function trustedJobPlans(options: CatalogOptions) {
  const { repoRoot, identity } = options;
  const trackedTests = execFileSync("git", ["ls-files", "-z", "tests/tooling"], {
    cwd: repoRoot,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) =>
      /^tests\/tooling\/(?:davinci\/|release\/)?[^/]+\.test\.(?:ts|mjs)$/.test(file),
    )
    .sort();
  assert.deepEqual(
    toolingTestFiles(repoRoot),
    trackedTests,
    "complete committed tooling inventory required",
  );
  const queue = identity.event === "merge_group";
  if (queue)
    assert.match(
      options.baseRevision ?? "",
      /^(?!0{40}$)[0-9a-f]{40}$/,
      "exact merge group base required",
    );
  const paths = queue ? changedPaths(options.baseRevision!, identity.sourceRevision, repoRoot) : [];
  const pr = queue
    ? planPrChecks({
        paths,
        eventName: identity.event,
        labels: options.labels ?? [],
        workspace: options.workspace ?? readJsWorkspace(repoRoot),
        cargoMetadata: options.cargoMetadata ?? readCargoMetadata(repoRoot),
      })
    : undefined;
  const captures = {
    "native-ssr-capture": nativeSsrCaptureRequired(paths) || nativeScopedCaptureRequired(paths),
    "native-setup-capture": nativeSetupCaptureRequired(paths),
    "native-vapor-capture": nativeVaporCaptureRequired(paths),
    "native-attribute-values-7502-capture": nativeAttributeValues7502CaptureRequired(paths),
  };
  const toolingPlan = (tier: "pr" | "merge") => ({
    ...planToolingTests(tier === "merge" ? [] : paths, { tier, cwd: repoRoot }),
    tier,
    leadSteps: toolingLeadSteps(tier, captures),
  });
  const fullTooling = toolingPlan("merge");
  const prTooling = queue ? toolingPlan("pr") : undefined;
  const outputs: Record<string, unknown> = pr
    ? {
        ...prCheckOutputs(pr),
        "rust-plan": pr.rust,
        "js-plan": pr.js,
        "source-contracts": pr.sourceContracts,
        js: pr.js.groups.length > 0 || pr.js.conformance.fresco || pr.js.conformance.ui,
      }
    : {};
  return {
    outputs,
    tooling:
      !!prTooling &&
      (toolingChecksRequired(prTooling, paths) ||
        Object.entries(captures).some(([key, value]) => key !== "native-setup-capture" && value)),
    canonical:
      queue &&
      canonicalCorpusRequired(
        paths,
        identity.event,
        changedLinks(options.baseRevision!, identity.sourceRevision, repoRoot),
      ),
    nuxt: (retirementFull: boolean) =>
      retirementFull || !queue || planProductIntegrations(paths).nuxt,
    dynamic(
      file: string,
      id: string,
      expression: unknown,
      inputs: Record<string, unknown>,
    ): MatrixCell[] | undefined {
      const key = `${file}/${id}`;
      if (!Object.hasOwn(dynamicExpressions, key)) return undefined;
      assert.deepEqual(
        expression,
        dynamicExpressions[key],
        `changed dynamic source matrix: ${key}`,
      );
      const include = (value: unknown) => {
        assert.ok(
          value && typeof value === "object" && "include" in value && Array.isArray(value.include),
        );
        return value.include as MatrixCell[];
      };
      switch (key) {
        case ".github/workflows/full-qualification.yml/test-scripts":
          return include(toolingShardMatrix(fullTooling));
        case ".github/workflows/01-rust-feature-tests.yml/rust-feature-tests":
          return include(allRustFeatureRows());
      }
      assert.ok(pr, "PR matrices require the retained retirement merge-group planner");
      switch (key) {
        case ".github/workflows/pr-source-checks.yml/affected-tooling":
          return include(toolingShardMatrix(prTooling!));
        case ".github/workflows/pr-source-checks.yml/pr-native-runtime":
          return pr.native.matrix.lane.map((lane) => ({ lane }));
        case ".github/workflows/pr-rust-checks.yml/pr-rust-build":
          return ["clippy", ...(inputs["run-source-contracts"] ? ["contracts"] : [])].map(
            (lane) => ({ lane }),
          );
        case ".github/workflows/pr-rust-differential.yml/differential":
          return include(pr.rust.differentialMatrix);
        case ".github/workflows/pr-rust-products.yml/pr-rust-shard":
          return include(pr.rust.testMatrix);
        case ".github/workflows/pr-rust-products.yml/rust-feature-tests":
          return include(pr.rust.featureMatrix);
        case ".github/workflows/pr-js-checks.yml/pr-js-package-tests":
          return pr.js.matrix.group.map((group) => ({ group }));
        default:
          throw new Error(`unreviewed dynamic source matrix: ${key}`);
      }
    },
  };
}

/** GitHub's cartesian axes and include/exclude expansion, before observing any jobs. */
export function staticMatrix(value: unknown): MatrixCell[] {
  if (value === undefined) return [{}];
  assert.ok(!JSON.stringify(value).includes("${{"), "unreviewed dynamic matrix value");
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value),
    "plain source matrix required",
  );
  const matrix = value as Record<string, unknown>;
  const axes = Object.entries(matrix).filter(([key]) => key !== "include" && key !== "exclude");
  let cells: MatrixCell[] = [{}];
  for (const [key, entries] of axes) {
    assert.ok(Array.isArray(entries) && entries.length > 0, `unreviewed matrix axis: ${key}`);
    assert.ok(!JSON.stringify(entries).includes("${{"), "unreviewed dynamic matrix value");
    cells = cells.flatMap((cell) =>
      entries.map((entry) => ({ ...cell, [key]: entry as QualifiedMatrixValue })),
    );
  }
  const matches = (cell: MatrixCell, fields: MatrixCell) =>
    Object.entries(fields).every(
      ([key, value]) => JSON.stringify(cell[key]) === JSON.stringify(value),
    );
  if (matrix.exclude !== undefined) {
    const excluded = matrix.exclude;
    assert.ok(Array.isArray(excluded));
    cells = cells.filter((cell) => !excluded.some((fields: MatrixCell) => matches(cell, fields)));
  }
  if (matrix.include !== undefined) {
    assert.ok(Array.isArray(matrix.include));
    const originals = axes.length ? cells.map((cell) => ({ ...cell })) : [];
    if (!axes.length) cells = [];
    for (const extra of matrix.include as MatrixCell[]) {
      const positions = originals
        .map((cell, index) => ({ cell, index }))
        .filter(({ cell }) =>
          axes.every(([key]) => !(key in extra) || matches(cell, { [key]: extra[key] })),
        );
      if (!positions.length) cells.push({ ...extra });
      else for (const { index } of positions) cells[index] = { ...cells[index], ...extra };
    }
  }
  assert.ok(cells.length > 0, "selected source matrix must contain cells");
  return cells;
}
