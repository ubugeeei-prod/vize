import assert from "node:assert/strict";
import { callBindings, jobContracts } from "./qualified-job-contracts.ts";

export type JobPolicyContext = {
  event: "merge_group" | "schedule" | "workflow_dispatch";
  retirementFull: boolean;
  deletionAudit: boolean;
  releaseQualification: boolean;
  releaseRef: boolean;
  inputs: Record<string, unknown>;
  tooling: boolean;
  canonical: boolean;
  nuxt: boolean;
};

const full = "github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'";
const rootFlag = "needs.iteration-plan.outputs.retirement-full == 'true'";
const rootFullJobs = new Set([
  "nix-flake",
  "vue-parity",
  "full-qualification",
  "full-js-report",
  "coverage",
]);

type WorkflowInput = { default?: unknown; type?: string; required?: boolean };

/** Resolve GitHub's implicit typed defaults before traversing a reusable call. */
export function workflowInputs(
  declarations: Record<string, WorkflowInput>,
  inherited: Record<string, unknown>,
  afterBoundary = false,
): Record<string, unknown> {
  const inputs = { ...inherited };
  const defaults: Record<string, unknown> = { string: "", boolean: false, number: 0 };
  for (const [key, input] of Object.entries(declarations)) {
    assert.ok(input.type && Object.hasOwn(defaults, input.type), `unreviewed input type: ${key}`);
    assert.ok(input.required === undefined || typeof input.required === "boolean");
    if (Object.hasOwn(input, "default"))
      assert.equal(typeof input.default, input.type, `untyped input default: ${key}`);
    if (Object.hasOwn(inputs, key)) continue;
    if (Object.hasOwn(input, "default")) inputs[key] = input.default;
    else if (input.required === true)
      assert.ok(afterBoundary, `unresolved required source input: ${key}`);
    else inputs[key] = defaults[input.type];
  }
  return inputs;
}

export function assertJobContracts(
  file: string,
  jobs: Record<string, { if?: string; uses?: string; with?: Record<string, unknown> }>,
) {
  const contract = jobContracts[file];
  assert.ok(contract, `unreviewed workflow: ${file}`);
  assert.deepEqual(
    Object.keys(jobs).sort(),
    Object.keys(contract).sort(),
    `changed source jobs: ${file}`,
  );
  for (const [id, job] of Object.entries(jobs)) {
    const expected = contract[id];
    assert.equal(job.uses ?? null, expected.uses, `changed reusable call: ${file}/${id}`);
    if (job.uses)
      assert.deepEqual(
        job.with ?? {},
        callBindings[`${file}/${id}`] ?? {},
        `changed reusable inputs: ${file}/${id}`,
      );
    const accepted = [expected.condition];
    if (expected.condition?.includes(full)) {
      if (file.endsWith("/full-qualification.yml"))
        accepted.push(expected.condition.replace(full, `${full} || inputs.retirement-full`));
      if (file.endsWith("/check.yml") && rootFullJobs.has(id))
        accepted.push(expected.condition.replace(full, `${full} || ${rootFlag}`));
    }
    if (file.endsWith("/check.yml") && id === "source-coverage") {
      accepted.push(expected.condition!.replace(" }}", ` || ${rootFlag} }}`));
    }
    assert.ok(
      accepted.includes(job.if ?? null),
      `unreviewed source condition: ${file}/${id}: ${job.if}`,
    );
  }
}

/** Evaluate the finite reviewed source policy on the all-success execution path. */
export function jobSelected(expression: string | undefined, context: JobPolicyContext): boolean {
  if (!expression) return true;
  const { event, inputs } = context;
  const body = expression.slice(4, -3).trim();
  const ordinary = "github.event_name == 'pull_request' || github.event_name == 'merge_group'";
  if ([ordinary, `always() && (${ordinary})`].includes(body)) return event === "merge_group";
  if (
    body ===
    `${ordinary} || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'`
  )
    return true;
  const fullBodies = [full, `${full} || inputs.retirement-full`, `${full} || ${rootFlag}`];
  for (const candidate of fullBodies) {
    if (
      [
        candidate,
        `always() && (${candidate})`,
        `!cancelled() && (${candidate})`,
        `always() && !cancelled() && (${candidate})`,
      ].includes(body)
    ) {
      return (
        event !== "merge_group" ||
        (candidate.includes("inputs.retirement-full")
          ? inputs["retirement-full"] === true
          : candidate.includes(rootFlag) && context.retirementFull)
      );
    }
  }
  const coverage = jobContracts[".github/workflows/check.yml"]["source-coverage"]
    .condition!.slice(4, -3)
    .trim();
  if ([coverage, `${coverage} || ${rootFlag}`].includes(body)) {
    return (
      event === "schedule" ||
      (event === "workflow_dispatch" && !(context.releaseQualification && context.releaseRef)) ||
      (body.includes(rootFlag) && context.retirementFull)
    );
  }
  const runRust = inputs["run-rust"] === true;
  const runJs = inputs["run-js"] === true;
  const rust = inputs["rust-plan"] as { featureTests?: boolean } | undefined;
  const js = inputs["js-plan"] as { matrix?: { group: string[] } } | undefined;
  const cases: Record<string, boolean> = {
    "github.event_name == 'workflow_dispatch' && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v'))":
      event === "workflow_dispatch" && context.releaseRef,
    "github.event_name == 'merge_group'": event === "merge_group",
    "needs.pr-source-plan.outputs.affected-tooling == 'true'": context.tooling,
    "always() && !contains(needs.*.result, 'cancelled')": true,
    "!cancelled() && needs.pr-source-plan.result == 'success' && needs.pr-source-plan.outputs.canonical-corpus == 'true'":
      context.canonical,
    "needs.plan.outputs.nuxt == 'true'": context.nuxt,
    "always()": true,
    "success()": true,
    "inputs.run-rust": runRust,
    "github.event_name == 'merge_group' && inputs.run-rust": event === "merge_group" && runRust,
    "inputs.run-rust && fromJSON(inputs.rust-plan).featureTests":
      runRust && rust?.featureTests === true,
    "inputs.run-original-project": inputs["run-original-project"] === true,
    "inputs.run-js && contains(fromJSON(inputs.js-plan).matrix.group, 'oxlint')":
      runJs && js?.matrix?.group.includes("oxlint") === true,
    "!cancelled() && needs.iteration-plan.outputs.full == 'true'": true,
    "always() && !cancelled() && needs.iteration-plan.outputs.full == 'true'": true,
    "!cancelled() && needs.iteration-plan.outputs.audit-required == 'true' && needs.qualified-source.result == 'success'":
      context.retirementFull || (event === "workflow_dispatch" && context.deletionAudit),
  };
  assert.ok(Object.hasOwn(cases, body), `unreviewed condition evaluation: ${body}`);
  return cases[body];
}

export function approvedInputs(
  values: Record<string, unknown>,
  inherited: Record<string, unknown>,
  outputs: Record<string, unknown>,
  context: Pick<JobPolicyContext, "retirementFull">,
  sourceRevision: string,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value !== "string" || !value.includes("${{")) {
      resolved[key] = value;
      continue;
    }
    const direct = /^\$\{\{ inputs\.([\w-]+) \}\}$/.exec(value);
    if (direct) {
      assert.ok(Object.hasOwn(inherited, direct[1]));
      resolved[key] = inherited[direct[1]];
      continue;
    }
    if (
      ["${{ github.sha }}", "${{ github.event.pull_request.head.sha || github.sha }}"].includes(
        value,
      )
    ) {
      resolved[key] = sourceRevision;
      continue;
    }
    if (value === "${{ needs.iteration-plan.outputs.retirement-full == 'true' }}") {
      resolved[key] = context.retirementFull;
      continue;
    }
    if (value === "${{ inputs.compare-rust-test-profile == true }}") {
      resolved[key] = inherited["compare-rust-test-profile"] === true;
      continue;
    }
    if (value === "${{ inputs.retirement-full && '-retirement-full' || '' }}") {
      assert.equal(key, "qualification-namespace");
      resolved[key] = inherited["retirement-full"] === true ? "-retirement-full" : "";
      continue;
    }
    const output = /^\$\{\{ needs\.pr-source-plan\.outputs\.([\w-]+)( == 'true')? \}\}$/.exec(
      value,
    );
    assert.ok(
      output && Object.hasOwn(outputs, output[1]),
      `unreviewed reusable input: ${key}: ${value}`,
    );
    resolved[key] = outputs[output[1]];
  }
  return resolved;
}
