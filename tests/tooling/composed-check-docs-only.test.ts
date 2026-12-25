import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { canonicalSourceReport } from "../../.x/support/compat/github/canonical-corpus-selection.mjs";
import { composeCheckReport } from "../../.x/support/compat/github/composed-check-report.ts";
import { aggregateCheckReportResults } from "../../.x/support/compat/github/require-needs-success.ts";
import { requireRustTier } from "../../.x/support/compat/github/require-rust-tier.ts";
import { planPrChecks, prCheckOutputs } from "../../.x/support/compat/github/plan-pr-checks.ts";
import { rustPackageDirectory } from "../../.x/support/repository-layout.ts";

type Needs = Record<string, { result: string; outputs?: Record<string, string> }>;
type Context = { needs: Needs; message: string; runRust?: string; featureTests?: string };
const bytes = readFileSync(
  new URL("./fixtures/composed-reports/docs-only-46887775172.json", import.meta.url),
);
const checkout = fileURLToPath(new URL("../..", import.meta.url));
const fixture = JSON.parse(bytes.toString("utf8")) as {
  run: number;
  event: string;
  contexts: Record<"rustSource" | "rustProducts" | "source" | "outer", Context>;
};

function observedPacket(): Needs {
  const { rustSource, rustProducts, source, outer } = fixture.contexts;
  const outputs: Record<string, string> = Object.fromEntries(
    Object.entries(source.needs).map(([job, value]) => [job + "-result", value.result]),
  );
  Object.assign(outputs, {
    "canonical-corpus-required": source.needs["pr-source-plan"].outputs!["canonical-corpus"],
    "rust-source-run": rustSource.runRust,
    "rust-source-build": rustSource.needs["pr-rust-build"].result,
    "rust-source-differential": rustSource.needs["merge-rust-differential"].result,
    "rust-products-run": rustProducts.runRust,
    "rust-products-cohort": rustProducts.needs["pr-rust-shard"].result,
    "rust-products-features": rustProducts.needs["rust-feature-tests"].result,
    "rust-products-features-required": rustProducts.featureTests,
  });
  const needs = structuredClone(outer.needs);
  needs["pr-source-checks"].outputs = outputs;
  return needs;
}

test("real docs-only Check packets preserve mandatory successes and legitimate optional skips", () => {
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    "5f193f302b6944cb5e152b4975e0fb60bc61d6f09b94d6575b4b67ed30e465eb",
  );
  assert.equal(fixture.run, 46887775172);
  const { rustSource, rustProducts, source, outer } = fixture.contexts;
  const plan = JSON.parse(source.needs["pr-source-plan"].outputs!["rust-plan"]);
  assert.deepEqual(plan.packages, ["vize_ast"]);
  assert.equal(plan.featureTests, false);
  assert.equal(rustSource.runRust, "true");
  assert.equal(rustProducts.runRust, "true");
  assert.equal(rustSource.needs["pr-rust-build"].result, "success");
  assert.equal(rustProducts.needs["pr-rust-shard"].result, "success");
  assert.equal(rustSource.needs["merge-rust-differential"].result, "skipped");
  assert.equal(rustProducts.needs["rust-feature-tests"].result, "skipped");
  const reports = [
    [
      "Rust source",
      requireRustTier(fixture.event, rustSource.runRust, rustSource.needs, "source"),
      rustSource,
    ],
    [
      "Rust products",
      requireRustTier(
        fixture.event,
        rustProducts.runRust,
        rustProducts.needs,
        "products",
        rustProducts.featureTests,
      ),
      rustProducts,
    ],
    ["Source products", canonicalSourceReport(source.needs, fixture.event), source],
    ["Check", aggregateCheckReportResults(outer.needs, fixture.event), outer],
  ] as const;
  for (const [, actual, context] of reports) {
    assert.equal(actual.exitCode, 0);
    assert.equal(actual.message, context.message);
  }
  const composed = composeCheckReport(observedPacket(), fixture.event);
  assert.equal(composed.exitCode, 0);
  assert.equal(
    composed.message,
    reports.map(([label, report]) => `${label}:\n${report.message}`).join("\n"),
  );
});

test("a healthy docs plan cannot turn all-skipped or disabled mandatory Rust into success", () => {
  const names = ["vize_ast", "vize_parser", "vize_ffi", "vize_compiler_emitter", "vize_inspector"];
  const root = "/repo";
  const plan = planPrChecks({
    paths: ["docs/guide.md"],
    eventName: "pull_request",
    labels: [],
    workspace: [],
    cargoMetadata: {
      workspace_root: root,
      workspace_members: names,
      packages: names.map((name) => ({
        id: name,
        name,
        manifest_path: `${root}/${rustPackageDirectory(checkout, name)}/Cargo.toml`,
        dependencies: [],
      })),
    },
  });
  assert.equal(prCheckOutputs(plan).rust, "true");
  assert.deepEqual(plan.rust.packages, ["vize_ast"]);
  assert.deepEqual(
    plan.rust.testMatrix.include.map((row) => row.cohort),
    ["compiler"],
  );
  const needs = observedPacket();
  const outputs = needs["pr-source-checks"].outputs!;
  assert.equal(outputs["pr-source-plan-result"], "success");
  for (const key of [
    "rust-source-build",
    "rust-source-differential",
    "rust-products-cohort",
    "rust-products-features",
  ])
    outputs[key] = "skipped";
  outputs["pr-rust-source-result"] = "skipped";
  outputs["pr-rust-products-result"] = "skipped";
  assert.equal(composeCheckReport(needs, fixture.event).exitCode, 1);
  const source = requireRustTier(
    "pull_request",
    "true",
    { "pr-rust-build": { result: "skipped" }, "merge-rust-differential": { result: "skipped" } },
    "source",
  );
  const products = requireRustTier(
    "pull_request",
    "true",
    { "pr-rust-shard": { result: "skipped" }, "rust-feature-tests": { result: "skipped" } },
    "products",
    "false",
  );
  assert.equal(source.exitCode, 1);
  assert.equal(products.exitCode, 1);
});
