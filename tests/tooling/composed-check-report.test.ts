import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { canonicalSourceReport } from "../../tools/support/compat/github/canonical-corpus-selection.mjs";
import { composeCheckReport } from "../../tools/support/compat/github/composed-check-report.ts";
import { sourceOutputPacket } from "../../tools/support/compat/github/composed-check-packet.ts";
import { aggregateCheckReportResults } from "../../tools/support/compat/github/require-needs-success.ts";
import { requireRustTier } from "../../tools/support/compat/github/require-rust-tier.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const entry = fileURLToPath(
  new URL("../../tools/support/compat/github/composed-check-report.ts", import.meta.url),
);
type Needs = Record<string, { result: string; outputs?: Record<string, string> }>;
const jobs = [
  "pr-source-plan",
  "pr-rust-source",
  "pr-rust-products",
  "pr-js-packages",
  "pr-native-runtime",
  "pr-playground-test",
  "nuxt-module-qualification",
  "canonical-corpus",
  "ci-selection-tests",
  "wasm-release-check",
  "affected-tooling-report",
];
const outer = [
  "iteration-plan",
  "fmt-rust",
  "check-js",
  "security-audit",
  "node-engine-compat",
  "check-vize-apps",
  "pr-source-checks",
  "instruction-counts",
  "level-dependency-direction",
];

function fixture(event: string, canonical: boolean, features: boolean): Needs {
  const fields: Record<string, string> = {
    "pr-source-plan-result": "success",
    "pr-rust-source-result": "success",
    "pr-rust-products-result": "success",
    "pr-js-packages-result": "success",
    "pr-native-runtime-result": "success",
    "pr-playground-test-result": "success",
    "nuxt-module-qualification-result": event === "merge_group" ? "success" : "skipped",
    "canonical-corpus-result": canonical ? "success" : "skipped",
    "ci-selection-tests-result": "success",
    "wasm-release-check-result": "success",
    "affected-tooling-report-result": "success",
    "canonical-corpus-required": String(canonical),
    "rust-source-run": "true",
    "rust-source-build": "success",
    "rust-source-differential": event === "merge_group" ? "success" : "skipped",
    "rust-products-run": "true",
    "rust-products-cohort": "success",
    "rust-products-features": features ? "success" : "skipped",
    "rust-products-features-required": String(features),
  };
  const needs = Object.fromEntries(outer.map((job) => [job, { result: "success" }])) as Needs;
  needs["pr-source-checks"].outputs = fields;
  return needs;
}

function accepted(run: () => { exitCode: number }): boolean {
  try {
    return run().exitCode === 0;
  } catch {
    return false;
  }
}

// Model the original report graph using its unchanged four authorities. Each
// nested report's own failure also becomes its caller's workflow conclusion.
function originalChain(needs: Needs, event: string): { exitCode: number } {
  const fields = needs["pr-source-checks"].outputs!;
  const source = requireRustTier(
    event,
    fields["rust-source-run"],
    {
      "merge-rust-differential": { result: fields["rust-source-differential"] },
      "pr-rust-build": { result: fields["rust-source-build"] },
    },
    "source",
  );
  const products = requireRustTier(
    event,
    fields["rust-products-run"],
    {
      "pr-rust-shard": { result: fields["rust-products-cohort"] },
      "rust-feature-tests": { result: fields["rust-products-features"] },
    },
    "products",
    fields["rust-products-features-required"],
  );
  const sourceNeeds: Record<string, { result: string; outputs?: Record<string, string> }> =
    Object.fromEntries(jobs.map((job) => [job, { result: fields[job + "-result"] }]));
  if (source.exitCode !== 0) sourceNeeds["pr-rust-source"].result = "failure";
  if (products.exitCode !== 0) sourceNeeds["pr-rust-products"].result = "failure";
  sourceNeeds["pr-source-plan"].outputs = {
    "canonical-corpus": fields["canonical-corpus-required"],
  };
  const report = canonicalSourceReport(sourceNeeds, event);
  const top = structuredClone(needs);
  if (report.exitCode !== 0) top["pr-source-checks"].result = "failure";
  return aggregateCheckReportResults(top, event);
}

test("one report retains the original nested policy for PR, full-ci and merge-group selections", () => {
  let comparisons = 0;
  for (const event of ["pull_request", "merge_group"])
    for (const canonical of [false, true])
      for (const features of [false, true]) {
        const base = fixture(event, canonical, features);
        assert.equal(composeCheckReport(base, event).exitCode, 0);
        const statusFields = Object.keys(base["pr-source-checks"].outputs!).filter(
          (key) =>
            key.endsWith("-result") ||
            [
              "rust-source-build",
              "rust-source-differential",
              "rust-products-cohort",
              "rust-products-features",
            ].includes(key),
        );
        for (const field of statusFields)
          for (const result of ["success", "failure", "cancelled", "skipped"]) {
            const needs = structuredClone(base);
            needs["pr-source-checks"].outputs![field] = result;
            assert.equal(
              accepted(() => composeCheckReport(needs, event)),
              accepted(() => originalChain(needs, event)),
              `${event}/${canonical}/${features}/${field}/${result}`,
            );
            comparisons++;
          }
        for (const job of outer)
          for (const result of ["success", "failure", "cancelled", "skipped"]) {
            const needs = structuredClone(base);
            needs[job].result = result;
            assert.equal(
              accepted(() => composeCheckReport(needs, event)),
              accepted(() => originalChain(needs, event)),
              `${event}/${job}/${result}`,
            );
            comparisons++;
          }
      }
  assert.equal(comparisons, 768);
});

test("missing or corrupted workflow outputs never become successful defaults", () => {
  const base = fixture("pull_request", false, false);
  const fields = base["pr-source-checks"].outputs!;
  assert.equal(Object.keys(fields).length, 19);
  for (const key of Object.keys(fields)) {
    const missing = structuredClone(base);
    delete missing["pr-source-checks"].outputs![key];
    assert.throws(() => composeCheckReport(missing, "pull_request"), new RegExp(key));
    for (const value of ["", "unknown", "true ", "SUCCESS"]) {
      const changed = structuredClone(base);
      changed["pr-source-checks"].outputs![key] = value;
      assert.throws(() => composeCheckReport(changed, "pull_request"), new RegExp(key));
    }
  }
  for (const value of [null, undefined, [], "{}", {}, Object.create(fields)])
    assert.throws(() => sourceOutputPacket(value));
  assert.throws(() => sourceOutputPacket({ ...fields, unknown: "success" }), /Unexpected.*unknown/);
  for (const value of [undefined, null, [], "{}"]) {
    const needs: unknown = { ...base, "pr-source-checks": { result: "success", outputs: value } };
    assert.throws(() => composeCheckReport(needs, "pull_request"), /source workflow/);
  }
});

test("disabled Rust, cancelled plans and all-skipped children fail despite successful caller outputs", () => {
  for (const event of ["pull_request", "merge_group"]) {
    for (const key of ["rust-source-run", "rust-products-run"]) {
      const needs = fixture(event, false, false);
      needs["pr-source-checks"].outputs![key] = "false";
      assert.throws(() => composeCheckReport(needs, event), /must run for every/);
    }
    const allSkipped = fixture(event, false, false);
    for (const key of Object.keys(allSkipped["pr-source-checks"].outputs!))
      if (
        key.endsWith("-result") ||
        [
          "rust-source-build",
          "rust-source-differential",
          "rust-products-cohort",
          "rust-products-features",
        ].includes(key)
      )
        allSkipped["pr-source-checks"].outputs![key] = "skipped";
    assert.equal(
      accepted(() => composeCheckReport(allSkipped, event)),
      false,
    );
    const cancelledPlan = fixture(event, false, true);
    cancelledPlan["pr-source-checks"].outputs!["pr-source-plan-result"] = "cancelled";
    assert.throws(() => composeCheckReport(cancelledPlan, event), /plan did not succeed/);
    delete cancelledPlan["pr-source-checks"].outputs!["canonical-corpus-required"];
    assert.throws(() => composeCheckReport(cancelledPlan, event), /canonical-corpus-required/);
  }
});

test("failure attribution names nested Rust groups even when all parent results say success", () => {
  for (const [key, label, job] of [
    ["rust-source-build", "Rust source", "pr-rust-build"],
    ["rust-products-cohort", "Rust products", "pr-rust-shard"],
    ["rust-products-features", "Rust products", "rust-feature-tests"],
  ]) {
    const needs = fixture("pull_request", false, true);
    needs["pr-source-checks"].outputs![key] = "failure";
    const report = composeCheckReport(needs, "pull_request");
    assert.equal(report.exitCode, 1);
    assert.ok(report.message.includes(label + ":"));
    assert.ok(report.message.includes(job + ": failure"));
  }
});

test("thrown refusals retain their gate scope, cause and outer cancellation", () => {
  const disabled = fixture("pull_request", false, true);
  disabled["pr-source-checks"].outputs!["rust-products-run"] = "false";
  assert.throws(
    () => composeCheckReport(disabled, "pull_request"),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /^Rust products:.*must run for every/);
      assert.ok(error.cause instanceof Error);
      assert.match(error.cause.message, /^Rust source checks must run/);
      return true;
    },
  );
  const cancelled = fixture("pull_request", false, false);
  cancelled["pr-source-checks"] = { result: "cancelled" };
  assert.throws(
    () => composeCheckReport(cancelled, "pull_request"),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(
        error.message,
        /^Source workflow outputs: Missing source workflow result outputs/,
      );
      assert.match(error.message, /pr-source-checks: cancelled/);
      assert.ok(error.cause instanceof Error);
      return true;
    },
  );
});

test("the actual Node entrypoint preserves refusal exits and successful advisory gate output", () => {
  const valid = fixture("pull_request", false, false);
  const failed = structuredClone(valid);
  failed["pr-source-checks"].outputs!["rust-products-cohort"] = "failure";
  for (const [needs, status, text] of [
    [valid, 0, "Rust source:"],
    [failed, 1, "pr-rust-shard: failure"],
  ] as const) {
    const result = spawnSync(process.execPath, [entry], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, NEEDS_JSON: JSON.stringify(needs), GITHUB_EVENT_NAME: "pull_request" },
    });
    assert.equal(result.status, status, result.stdout + result.stderr);
    assert.equal(result.stderr, "");
    assert.ok(result.stdout.includes(text));
  }
  for (const raw of ["", "{", "null", '{"instruction-counts":{"result":"success"}}']) {
    const result = spawnSync(process.execPath, [entry], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, NEEDS_JSON: raw, GITHUB_EVENT_NAME: "pull_request" },
    });
    assert.notEqual(result.status, 0);
    assert.notEqual(result.stderr, "");
  }
});
