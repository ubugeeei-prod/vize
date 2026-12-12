import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file: string) => parse(readFileSync(path.join(root, file), "utf8"));
const check = read(".github/workflows/check.yml");
const full = read(".github/workflows/full-qualification.yml");
const v1 = read(".github/workflows/v1-supported-matrix.yml");
const caller = check.jobs["full-qualification"];
const parameter = "enforce-v1-complete";
const output = "v1-completeness-required";

// Follow the actual planner output through the caller and the reusable workflow.
// The old caller has no input and its v1 callee unconditionally enforces true.
function admission(event: string, ref: string, flag?: string) {
  const result = spawnSync(process.execPath, ["tools/support/compat/github/plan-check-inputs.ts"], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_EVENT_NAME: event,
      GITHUB_REF: ref,
      RELEASE_QUALIFICATION: flag,
      GITHUB_OUTPUT: "",
      GITHUB_STEP_SUMMARY: "",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  const outputs = Object.fromEntries(
    result.stdout
      .trim()
      .split("\n")
      .map((line) => line.split("=")),
  );
  const input = full.on.workflow_call.inputs[parameter];
  let required = input?.default ?? true;
  if (caller.with[parameter] !== undefined) {
    assert.equal(
      caller.with[parameter],
      "${{ needs.iteration-plan.outputs.v1-completeness-required != 'false' }}",
    );
    required = outputs[output] !== "false";
  }
  const downstream = full.jobs["v1-supported-matrix"].with.enforce_complete;
  if (typeof downstream === "boolean") return downstream;
  assert.equal(downstream, "${{ inputs.enforce-v1-complete != false }}");
  return required !== false;
}

const cases = [
  [
    "captured 0.x qualification",
    "workflow_dispatch",
    "refs/heads/release/v0.844.0-qa-full-20261205-463bb1ce",
    "true",
    false,
  ],
  ["explicit 0.x", "workflow_dispatch", "refs/heads/release/v0.844.0", "true", false],
  [
    "explicit 0.x prerelease",
    "workflow_dispatch",
    "refs/heads/release/v0.844.0-qa.0",
    "true",
    false,
  ],
  ["missing flag", "workflow_dispatch", "refs/heads/release/v0.844.0", undefined, true],
  ["false flag", "workflow_dispatch", "refs/heads/release/v0.844.0", "false", true],
  ["nonboolean flag", "workflow_dispatch", "refs/heads/release/v0.844.0", "1", true],
  ["v1 alpha", "workflow_dispatch", "refs/heads/release/v1.0.0-alpha.1", "true", true],
  ["v1 tag", "workflow_dispatch", "refs/tags/v1.0.0-alpha.1", "true", true],
  ["0.x tag", "workflow_dispatch", "refs/tags/v0.844.0", "true", true],
  ["ordinary full", "workflow_dispatch", "refs/heads/main", "false", true],
  ["unvalidated main", "workflow_dispatch", "refs/heads/main", "true", true],
  ["schedule", "schedule", "refs/heads/release/v0.844.0", "true", true],
  ["malformed patch", "workflow_dispatch", "refs/heads/release/v0.844", "true", true],
  ["leading zero", "workflow_dispatch", "refs/heads/release/v0.0844.0", "true", true],
  ["invalid prerelease", "workflow_dispatch", "refs/heads/release/v0.844.0-01", "true", true],
  ["unvalidated metadata", "workflow_dispatch", "refs/heads/release/v0.844.0+meta", "true", true],
  ["ref lookalike", "workflow_dispatch", "refs/heads/other/release/v0.844.0", "true", true],
] as const;

for (const [name, event, ref, flag, expected] of cases) {
  test(`${name} routes v1 completeness through the real caller`, () => {
    assert.equal(admission(event, ref, flag), expected);
  });
}

test("the reusable default and missing planner output remain strict", () => {
  assert.deepEqual(full.on.workflow_call.inputs[parameter], {
    type: "boolean",
    default: true,
  });
  assert.equal(caller.needs, "iteration-plan");
  assert.equal(
    check.jobs["iteration-plan"].outputs[output],
    "${{ steps.plan.outputs.v1-completeness-required }}",
  );
  const plan = check.jobs["iteration-plan"].steps.find(
    (step: { id?: string }) => step.id === "plan",
  );
  assert.equal(plan.env.RELEASE_QUALIFICATION, "${{ inputs.release-qualification == true }}");
});

test("manifest freshness, closed contracts and strict v1 admission stay present", () => {
  const steps = v1.jobs["inventory-contract"].steps;
  assert.equal(
    steps.find((step: { name?: string }) => step.name === "Reject a stale generated manifest").run,
    "node tools/commands/release/v1-support-matrix.ts --check",
  );
  assert.equal(
    steps.find(
      (step: { name?: string }) =>
        step.name === "Verify closed support, boundary and identity inventories",
    ).run,
    '. "${{ env.VIZE_CI_FILES }}/verify-qualification-contracts.sh"',
  );
  const contracts = readFileSync(
    path.join(
      root,
      ".github/scripts/workflows/v1-supported-matrix/verify-qualification-contracts.sh",
    ),
    "utf8",
  );
  for (const file of [
    "tests/tooling/v1-supported-matrix.test.ts",
    "tests/tooling/v1-exact-candidate.test.ts",
    "tests/tooling/v1-five-case-receipts.test.ts",
    "tests/tooling/v1-admission.test.ts",
    "tests/tooling/v1-qualification-admission.test.ts",
    "tests/tooling/full-qualification-release-channel.test.ts",
  ]) {
    assert.match(contracts, new RegExp(file.replaceAll(".", "\\.")));
  }
  // Completeness is enforced after receipts are joined, not against the static inventory.
  assert.equal(
    steps.some(
      (step: { name?: string }) => step.name === "Enforce complete exact-candidate qualification",
    ),
    false,
  );
  assert.equal(v1.jobs.admission.with.enforce_complete, "${{ inputs.enforce_complete }}");
  const hostAdmission = readFileSync(
    path.join(root, "tools/ci/workflows/02-v1-admission/scripts/admit-every-required-host-row.sh"),
    "utf8",
  );
  assert.match(
    hostAdmission,
    /if \[ "\$ENFORCE_COMPLETE" = true \]; then args\+=\(--enforce-complete\); fi/,
  );
  assert.match(hostAdmission, /node tools\/commands\/release\/v1-qualification-admission\.ts/);
});
