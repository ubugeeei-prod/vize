import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

export const sourceResultJobs = [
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
] as const;

type Kind = "source" | "rust-source" | "rust-products";

// CI selection imports plain result assertions before package installation.
// Only explicit YAML archive operations need the optional parser dependency.
function parseYaml(source: string): Record<string, unknown> {
  const parser = createRequire(import.meta.url)("yaml") as {
    parse: (text: string) => Record<string, unknown>;
  };
  return parser.parse(source);
}
const expression = (value: string) => `\${{ ${value} }}`;
const mappings: Record<Kind, Record<string, string>> = {
  source: {
    ...Object.fromEntries(
      sourceResultJobs.map((id) => [`${id}-result`, expression(`jobs.${id}.result`)]),
    ),
    "canonical-corpus-required": expression("jobs.pr-source-plan.outputs.canonical-corpus"),
    "rust-source-run": expression("jobs.pr-rust-source.outputs.run-rust"),
    "rust-source-build": expression("jobs.pr-rust-source.outputs.pr-rust-build"),
    "rust-source-differential": expression("jobs.pr-rust-source.outputs.merge-rust-differential"),
    "rust-products-run": expression("jobs.pr-rust-products.outputs.run-rust"),
    "rust-products-cohort": expression("jobs.pr-rust-products.outputs.pr-rust-shard"),
    "rust-products-features": expression("jobs.pr-rust-products.outputs.rust-feature-tests"),
    "rust-products-features-required": expression(
      "jobs.pr-rust-products.outputs.features-required",
    ),
  },
  "rust-source": {
    "run-rust": expression("inputs.run-rust"),
    "pr-rust-build": expression("jobs.pr-rust-build.result"),
    "merge-rust-differential": expression("jobs.merge-rust-differential.result"),
  },
  "rust-products": {
    "run-rust": expression("inputs.run-rust"),
    "pr-rust-shard": expression("jobs.pr-rust-shard.result"),
    "rust-feature-tests": expression("jobs.rust-feature-tests.result"),
    "features-required": expression("fromJSON(inputs.rust-plan).featureTests"),
  },
};

function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** Authenticate the actual compact result wiring; no synthetic current report jobs. */
export function requireResultOutputs(workflow: unknown, kind: Kind): void {
  const value = object(workflow);
  const outputs = object(object(object(value.on).workflow_call).outputs);
  assert.deepEqual(
    Object.fromEntries(Object.entries(outputs).map(([key, output]) => [key, object(output).value])),
    mappings[kind],
    `${kind}: exact result outputs, never last matrix cell outputs or success defaults`,
  );
  const jobs = object(value.jobs);
  for (const expected of Object.values(mappings[kind])) {
    const id = /^\$\{\{ jobs\.([a-z-]+)\./.exec(expected)?.[1];
    if (id) assert(Object.hasOwn(jobs, id), `${kind}: result of real job ${id}`);
  }
  const retired = {
    source: "source-report",
    "rust-source": "rust-source-report",
    "rust-products": "rust-product-report",
  }[kind];
  assert.equal(Object.hasOwn(jobs, retired), false, `${retired} is composed in the final report`);
}

/** Restore only the authenticated composition boundary for historical whole-job comparisons. */
export function restoreComposedSourceReport(before: unknown, current: unknown): void {
  requireResultOutputs(current, "source");
  const previous = object(before);
  const jobs = object(previous.jobs);
  assert.equal(object(jobs["source-report"]).name, "PR source report");
  delete jobs["source-report"];
  Reflect.set(object(current), "on", structuredClone(previous.on));
}

export function requireSourceJobResult(workflow: unknown, job: string): void {
  assert((sourceResultJobs as readonly string[]).includes(job), job);
  requireResultOutputs(workflow, "source");
}

/** The retained final gate owns the complete composed decision and existing runtime. */
export function requireComposedGate(workflow: unknown): Record<string, unknown> {
  const report = object(object(object(workflow).jobs)["test-report"]);
  const steps = report.steps as Record<string, unknown>[];
  assert(Array.isArray(steps));
  const gate = steps.find((step) => step.id === "gate");
  assert(gate);
  // A frozen workflow names the tools folder as before the role folders. This
  // module also runs outside a checkout, so it maps the name itself.
  assert.equal(
    String(gate.run).replace(" tools/", " .x/"),
    "node .x/support/compat/github/composed-check-report.ts",
  );
  assert.deepEqual(gate.env, { NEEDS_JSON: "${{ toJSON(needs) }}" });
  assert.equal(gate.if, undefined);
  assert.equal(gate["continue-on-error"], undefined);
  const runtime = steps.findIndex(
    (step) => typeof step.uses === "string" && step.uses.startsWith("actions/setup-node@"),
  );
  assert(runtime >= 0 && runtime < steps.indexOf(gate));
  assert.deepEqual(steps[runtime], {
    uses: "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
    with: { "node-version-file": "package.json", "package-manager-cache": false },
  });
  assert.equal(
    report.if,
    "${{ always() && (github.event_name == 'pull_request' || github.event_name == 'merge_group') }}",
  );
  return report;
}

const archives = {
  source: {
    id: "source-report",
    sha: "16ede1d91454579d54918b51cfe70ae56e768bb279216e501e867c04742968e8",
  },
  "rust-source": {
    id: "rust-source-report",
    sha: "d66dd9f1a14da88a945d76fe97842df08efffefde57e90b90503b2ca66b32573",
  },
  "rust-products": {
    id: "rust-product-report",
    sha: "ccce53630b1d8300e88a92441cbb9634d04dd0674758c3c3ec19e82cdf8e1f0f",
  },
};

/** Frozen previous report bytes are used only to retain historical custody witnesses. */
export function archivedReportText(kind: Kind): string {
  const text = readFileSync(
    new URL(`../fixtures/composed-reports/${kind}.before.yml.txt`, import.meta.url),
    "utf8",
  );
  assert.equal(createHash("sha256").update(text).digest("hex"), archives[kind].sha);
  return text;
}

export function archivedReport<T = Record<string, unknown>>(kind: Kind): T {
  return parseYaml(archivedReportText(kind))[archives[kind].id] as T;
}

/** Explicit test packet for exercising the real final CLI, never a production default. */
export function successfulComposedNeeds(jobs: readonly string[], event: string) {
  const outputs: Record<string, string> = {
    ...Object.fromEntries(sourceResultJobs.map((id) => [`${id}-result`, "success"])),
    "nuxt-module-qualification-result": event === "merge_group" ? "success" : "skipped",
    "canonical-corpus-result": "skipped",
    "canonical-corpus-required": "false",
    "rust-source-run": "true",
    "rust-source-build": "success",
    "rust-source-differential": event === "merge_group" ? "success" : "skipped",
    "rust-products-run": "true",
    "rust-products-cohort": "success",
    "rust-products-features": "success",
    "rust-products-features-required": "true",
  };
  const needs: Record<string, { result: string; outputs?: Record<string, string> }> =
    Object.fromEntries(jobs.map((job) => [job, { result: "success" }]));
  assert(Object.hasOwn(needs, "pr-source-checks"));
  needs["pr-source-checks"].outputs = outputs;
  return needs;
}

/** Remove only the authenticated additive workflow-call output block for byte comparison. */
export function withoutResultOutputs(text: string, kind: Kind): string {
  requireResultOutputs(parseYaml(text), kind);
  const lines = text.split("\n");
  const start = lines.indexOf("    outputs:");
  assert(start > lines.indexOf("on:") && start < lines.indexOf("permissions:"));
  let end = start + 1;
  while (end < lines.length && (lines[end] === "" || /^ {5}/.test(lines[end]))) end++;
  return [...lines.slice(0, start), ...lines.slice(end)].join("\n");
}
