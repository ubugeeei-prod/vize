import assert from "node:assert/strict";

export const qualificationSuffix = "${{ inputs.qualification-namespace }}";
export const fullNamespace = "${{ inputs.retirement-full && '-retirement-full' || '' }}";
export const ssrNamespace = "${{ inputs.retirement-full == 'true' && '-retirement-full' || '' }}";
const retirementFlag = "${{ inputs.retirement-full }}";
type Step = {
  name?: string;
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
};
type Job = { with?: Record<string, unknown>; steps?: Step[]; strategy?: { matrix?: unknown } };
export type NamespacedWorkflow = {
  on: { workflow_call: { inputs?: Record<string, unknown> } };
  concurrency?: { group: string };
  jobs: Record<string, Job>;
};
export type NamespacedAction = { inputs?: Record<string, unknown>; runs: { steps: Step[] } };
const omit = (value: Record<string, unknown>, key: string) =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
const expectedArtifacts: Record<string, string> = {
  "08-nuxt2-module": "nuxt2-module-proof-${{ github.sha }}",
  "08-nuxt2-bridge":
    "nuxt2-bridge-proof-${{ matrix.builder }}-${{ github.event.pull_request.head.sha || github.sha }}",
  "08-nuxt3-module": "nuxt3-module-proof-${{ github.sha }}",
  "08-nuxt-styles": "${{ matrix.proof }}-${{ github.sha }}",
};

/** These scoped reversals apply only to historical comparisons of cloned documents. */
export function restoreNuxtNamespace(owner: string, workflow: NamespacedWorkflow) {
  assert.ok(
    owner === "08-nuxt-vite-products" ||
      owner === "08-vite-plus-types" ||
      Object.hasOwn(expectedArtifacts, owner),
  );
  const call = workflow.on.workflow_call;
  assert.deepEqual(call.inputs?.["qualification-namespace"], { type: "string", default: "" });
  call.inputs = omit(call.inputs!, "qualification-namespace");
  if (owner === "08-nuxt-vite-products" || owner === "08-nuxt-styles") {
    assert.deepEqual(call.inputs["retirement-full"], { type: "boolean", default: false });
    call.inputs = omit(call.inputs, "retirement-full");
  }
  assert.deepEqual(call.inputs, {});
  delete call.inputs;
  assert.deepEqual(call, {});
  // The original empty YAML workflow_call declaration parses as null.
  Object.assign(workflow.on, { workflow_call: null });
  if (owner === "08-nuxt-vite-products") {
    for (const [id, job] of Object.entries(workflow.jobs)) {
      assert.deepEqual(
        job.with,
        id === "nuxt4-styles"
          ? { "retirement-full": retirementFlag, "qualification-namespace": qualificationSuffix }
          : { "qualification-namespace": qualificationSuffix },
      );
      delete job.with;
    }
    return;
  }
  assert.ok(workflow.concurrency);
  assert.ok(workflow.concurrency.group.endsWith(qualificationSuffix));
  workflow.concurrency.group = workflow.concurrency.group.slice(0, -qualificationSuffix.length);
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);
  const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(uploads.length, owner === "08-vite-plus-types" ? 0 : 1);
  for (const upload of uploads) {
    assert.equal(upload.with?.name, expectedArtifacts[owner] + qualificationSuffix);
    upload.with!.name = expectedArtifacts[owner];
  }
  if (owner === "08-nuxt-styles") {
    const select = steps.find((step) => step.name === "Select changed product inputs");
    assert.equal(select?.env?.RETIREMENT_FULL, "${{ inputs.retirement-full == true }}");
    select!.env = omit(select!.env!, "RETIREMENT_FULL");
  }
}

export function restoreSsrNamespace(action: NamespacedAction) {
  assert.deepEqual(action.inputs, {
    "qualification-namespace": {
      description: "Internal suffix for an independent full qualification call path",
      required: false,
      default: "",
    },
  });
  delete action.inputs;
  const uploads = action.runs.steps.filter((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(uploads.length, 1);
  const base = "native-ssr-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.sha }}";
  assert.equal(uploads[0].with?.name, base + qualificationSuffix);
  uploads[0].with!.name = base;
}

export function restoreFullSsrControls(action: NamespacedAction) {
  assert.deepEqual(action.inputs?.["retirement-full"], {
    description: "Run the complete native tail for a qualified retirement merge group",
    required: false,
    default: "false",
  });
  action.inputs = omit(action.inputs!, "retirement-full");
  const ssr = action.runs.steps.find((step) => step.uses === "./.github/actions/test-native-ssr");
  assert.ok(ssr);
  assert.equal(
    ssr.if,
    "${{ github.event_name != 'merge_group' || inputs.retirement-full == 'true' }}",
  );
  assert.deepEqual(ssr.with, { "qualification-namespace": ssrNamespace });
  ssr.if = "${{ github.event_name != 'merge_group' }}";
  delete ssr.with;
}
