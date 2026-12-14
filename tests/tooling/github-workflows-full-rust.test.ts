import { beforeCoverageCacheBypass } from "./support/coverage-cache-successor.ts";
import { restoreCiLibraryPaths } from "./support/ci-library-paths.ts";
import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { parse } from "yaml";
import { restoreFullPlaygroundVrtGate } from "./support/frontend-playground-reporting.ts";
import { restoreBeforeContentMapperHost } from "./support/full-rust-mapper-host.ts";
import {
  normalizePortabilityRun,
  portabilityRun,
  portabilityRunBeforeL4,
  portabilityStep,
} from "./support/davinci-portability.ts";
import {
  checkWorkflowJobSources,
  readRepoFile,
  restorePinnedWildAction,
  restoreVpVersionPin,
  restoreRustToolchainPin,
  root,
} from "./support/github-workflows.ts";

type Step = {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  "continue-on-error"?: boolean;
};
type Job = {
  if?: string;
  needs?: string[];
  env?: Record<string, string>;
  outputs?: Record<string, string>;
  steps: Step[];
  "continue-on-error"?: boolean;
};
const check = parse(checkWorkflowJobSources()) as {
  on: { workflow_dispatch: { inputs: Record<string, { default: boolean }> } };
  jobs: Record<string, Job>;
};
const seed = parse(readAutomationPrograms(".github", "workflows", "rust-pr-target-seed.yml")) as {
  jobs: Record<string, Job>;
};
const workspace = check.jobs["full-rust-workspace"];
const tail = check.jobs["rust-native-differential"];
const aggregate = check.jobs["clippy-and-test"];
const producerNames = [
  "rust-clippy-portability",
  "rust-davinci-allocations",
  "rust-native-differential",
];
const report = check.jobs["full-rust-report"];
const use = (job: Job, action: string) => job.steps.find((step) => step.uses?.startsWith(action));
const runtimeStep = {
  name: "Provision the locked Full Rust native runtime",
  run: "node tools/support/compat/github/full-rust-runtime.ts",
};

function restoreBeforeRuntimeProvisioning(job: Job) {
  const matches = job.steps.flatMap((step, index) =>
    step.name === runtimeStep.name ? [index] : [],
  );
  assert.equal(matches.length, 1, "exactly one reviewed native runtime step is required");
  const index = matches[0];
  assert.deepEqual(job.steps[index], runtimeStep);
  assert.equal(job.steps[index - 1]?.name, "Install full-workspace nextest");
  assert.equal(
    job.steps[index + 1]?.name,
    "Run the original test profile for same-source comparison",
  );
  job.steps.splice(index, 1);
}

void test("full workspace shares the seeded compiler, linker, target path and ci profile", () => {
  const producer = seed.jobs["rust-pr-target-seed"];
  for (const action of ["dtolnay/rust-toolchain@", "./.github/actions/setup-wild-http-recovery"])
    assert.deepEqual(use(workspace, action), use(producer, action));
  assert.deepEqual(
    use(workspace, "./.github/actions/setup-rust-sticky-cache")?.with,
    use(producer, "./.github/actions/setup-rust-sticky-cache")?.with,
  );
  assert.equal(workspace.env?.CARGO_BUILD_JOBS, producer.env?.CARGO_BUILD_JOBS);
  const channel = readRepoFile("rust-toolchain.toml").match(/^channel = "([^"]+)"/m)?.[1];
  assert.equal(use(workspace, "dtolnay/rust-toolchain@")?.with?.toolchain, channel);
  const run = workspace.steps.find(
    (step) => step.name === "Run and inventory every workspace test and doctest",
  );
  assert.equal(run?.if, "${{ !cancelled() }}");
  assert.equal(
    run?.run,
    "node tools/support/compat/github/run-rust-workspace-tests.ts --cargo-profile ci --capture-typechecker-workspace",
  );
  assert.equal(use(workspace, "taiki-e/install-action@")?.with?.tool, "cargo-nextest@0.9.146");
  // Existing benchmark callers retain their original default build profile.
  assert.match(
    readRepoFile("tools", "support", "compat", "github", "run-rust-workspace-tests.ts"),
    /"cargo-profile": \{ type: "string", default: "test" \}/,
  );
});

void test("full workspace retains native runtimes, frozen dependencies and result artifacts", () => {
  assert.equal(workspace.env?.VIZE_TEST_REQUIRE_TSGO, "1");
  assert.equal(workspace.env?.VIZE_NUXT_CONFIG_ITERATIONS, "100");
  assert.equal(workspace.env?.VIZE_TEST_DISABLE_TSGO, undefined);
  assert.deepEqual(
    workspace.steps.find(
      (step) => step.name === "Install Pkl CLI and hydrate pinned native fixture",
    ),
    tail.steps.find((step) => step.name === "Install Pkl CLI and hydrate pinned native fixture"),
  );
  assert.equal(use(workspace, "voidzero-dev/setup-vp@")?.with?.["run-install"], true);
  for (const action of [
    "./.github/actions/upload-rust-full-workspace-results",
    "./.github/actions/retain-sfc-runtime",
  ])
    assert.equal(use(workspace, action)?.if, "${{ always() }}");
  const upload = parse(
    readAutomationPrograms(
      ".github",
      "actions",
      "upload-rust-full-workspace-results",
      "action.yml",
    ),
  ) as { runs: { steps: Step[] } };
  assert.equal(
    upload.runs.steps[0].with?.name,
    "rust-full-workspace-${{ github.sha }}-${{ github.run_attempt }}",
  );
  assert.equal(upload.runs.steps[0].with?.path, "target/nextest/full/");
});

void test("independent native tail cannot hide a missing or failed workspace execution", () => {
  assert.equal(workspace.needs, undefined);
  assert.equal(tail.needs, undefined);
  assert.equal(
    workspace.if,
    "${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
  );
  assert.equal(
    report.if,
    "${{ always() && !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
  );
  assert.deepEqual(report.needs, ["full-rust-workspace", "clippy-and-test"]);
  for (const job of [workspace, tail, aggregate, report])
    assert.notEqual(job["continue-on-error"], true);
  assert.equal(
    use(tail, "./.github/actions/test-rust-workspace-differential")?.with?.[
      "workspace-already-tested"
    ],
    "true",
  );
  const download = use(report, "actions/download-artifact@");
  assert.equal(
    download?.with?.name,
    "rust-full-workspace-${{ github.sha }}-${{ needs.full-rust-workspace.outputs.producer-attempt }}",
  );
  assert.deepEqual(workspace.outputs, {
    "producer-attempt": "${{ steps.workspace.outputs.producer-attempt }}",
  });
  assert.equal(workspace.env?.RUST_TEST_THREADS, "4");
  const verification = report.steps.find(
    (step) => step.name === "Verify complete same-head workspace execution",
  );
  assert.equal(verification?.env?.SOURCE_SHA, "${{ github.sha }}");
  assert.equal(verification?.env?.NEEDS_JSON, "${{ toJSON(needs) }}");
  assert.equal(
    verification?.run,
    'node tools/support/compat/github/rust-workspace-inventory.ts verify "$SOURCE_SHA" .artifacts/rust-full-workspace "$PRODUCER_ATTEMPT"',
  );
  const observations = report.steps.at(-1);
  assert.deepEqual(observations?.env, {
    SOURCE_SHA: "${{ github.sha }}",
    PRODUCER_ATTEMPT: "${{ needs.full-rust-workspace.outputs.producer-attempt }}",
  });
  assert.equal(observations?.if, undefined);
  assert.notEqual(observations?.["continue-on-error"], true);
  assert.equal(
    observations?.run,
    'node tests/differential/typechecker-workspace.ts verify "$SOURCE_SHA" .artifacts/rust-full-workspace "$GITHUB_RUN_ID" "$PRODUCER_ATTEMPT"',
  );
});

void test("the same-name Rust aggregate requires every independent producer to succeed", () => {
  assert.deepEqual(aggregate.needs, producerNames);
  assert.equal(
    aggregate.if,
    "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
  );
  for (const name of producerNames) {
    const producer = check.jobs[name];
    assert.equal(producer.needs, undefined, `${name} must start independently`);
    assert.equal(
      producer.if,
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    );
    assert.equal(producer.env?.VIZE_NUXT_CONFIG_ITERATIONS, "100", name);
    assert.notEqual(producer["continue-on-error"], true, name);
  }
  const step = aggregate.steps.find((candidate) =>
    candidate.run?.includes("require-needs-success.ts"),
  );
  assert.ok(step);
  assert.equal(step.run, "node tools/support/compat/github/require-needs-success.ts");
  assert.deepEqual(step.env, { NEEDS_JSON: "${{ toJSON(needs) }}" });
  assert.equal(step.if, undefined);
  assert.notEqual(step["continue-on-error"], true);
  assert.equal(
    tail.steps.find((candidate) => candidate.name === "Test")?.env?.VIZE_TEST_REQUIRE_TSGO,
    "1",
  );
  assert.equal(use(tail, "./.github/actions/retain-sfc-runtime")?.if, "${{ always() }}");
  const succeeded = Object.fromEntries(producerNames.map((name) => [name, { result: "success" }]));
  const execute = (needs: unknown) =>
    spawnSync(
      process.execPath,
      [path.join(root, "tools/support/compat/github/require-needs-success.ts")],
      { encoding: "utf8", env: { ...process.env, NEEDS_JSON: JSON.stringify(needs) } },
    );
  const success = execute(succeeded);
  assert.ifError(success.error);
  assert.equal(success.status, 0, success.stderr);
  for (const name of producerNames) {
    for (const result of ["failure", "cancelled", "skipped", "in_progress"]) {
      const rejected = execute({ ...succeeded, [name]: { result } });
      assert.ifError(rejected.error);
      assert.equal(rejected.status, 1, `${name}: ${result}`);
      assert.ok(rejected.stderr.includes(`${name}: ${result}`), rejected.stderr);
    }
    const missing = { ...succeeded };
    delete missing[name];
    // The workflow's exact needs vector is checked above; a present producer
    // with no result must also fail the real command rather than count green.
    const malformed = execute({ ...missing, [name]: {} });
    assert.equal(malformed.status, 1, name);
    assert.match(malformed.stderr, /reported no result/);
  }
});

void test("expensive original-profile comparison is opt-in and requested parity fails closed", () => {
  assert.equal(check.on.workflow_dispatch.inputs["compare-rust-test-profile"].default, false);
  const original = workspace.steps.find(
    (step) => step.name === "Run the original test profile for same-source comparison",
  );
  assert.equal(
    original?.if,
    "${{ !cancelled() && github.event_name == 'workflow_dispatch' && inputs.compare-rust-test-profile }}",
  );
  assert.equal(
    original?.run,
    "node tools/support/compat/github/run-rust-workspace-tests.ts --cargo-profile test --output target/nextest/full/workspace-reference-timing.json",
  );
  const compare = report.steps.find(
    (step) => step.name === "Require the requested same-source test and ci inventories",
  );
  assert.equal(
    compare?.if,
    "${{ github.event_name == 'workflow_dispatch' && inputs.compare-rust-test-profile }}",
  );
  assert.equal(
    compare?.run,
    'node tools/support/compat/github/rust-workspace-inventory.ts compare .artifacts/rust-full-workspace/workspace-inventory-test.json .artifacts/rust-full-workspace/workspace-inventory-ci.json "$PRODUCER_ATTEMPT"',
  );
});

void test("full-only extraction preserves all seventeen complete original job objects", () => {
  const full = parse(readAutomationPrograms(".github/workflows/full-qualification.yml"));
  const original = structuredClone(full.jobs);
  // The independent Bun host follows the unchanged ambient package gate.
  assert.deepEqual(original["full-js-package-tests"].steps.pop(), {
    name: "Test the pinned Bun 1.3 host",
    if: "${{ !cancelled() && matrix.group == 'builders' && hashFiles('npm/native/*.node') != '' }}",
    uses: "./.github/actions/test-bun-host",
  });
  // This later transfer from Check has a separate complete job contract.
  original["branch-coverage"] = beforeCoverageCacheBypass(original["branch-coverage"], "branch");
  assert.equal(restoreVpVersionPin(original["branch-coverage"].steps), 1);
  assert.equal(
    createHash("sha256").update(JSON.stringify(original["branch-coverage"])).digest("hex"),
    "1ee09264dca3bdb4046838b6066b0f4432482b80124ce59484c21a1575b4f65b",
  );
  delete original["branch-coverage"];
  // The experimental Cargo feature lane joined later with its own row contract.
  assert.deepEqual(original["rust-feature-tests"], {
    if: "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    uses: "./.github/workflows/01-rust-feature-tests.yml",
  });
  delete original["rust-feature-tests"];
  assert.deepEqual(original["v1-supported-matrix"], {
    if: "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    uses: "./.github/workflows/v1-supported-matrix.yml",
    with: { enforce_complete: "${{ inputs.enforce-v1-complete != false }}" },
  });
  delete original["v1-supported-matrix"];
  assert.deepEqual(original["nuxt-module-qualification"], {
    name: "Nuxt and Vite release products",
    uses: "./.github/workflows/08-nuxt-vite-products.yml",
  });
  delete original["nuxt-module-qualification"];
  // #6853/#6854 add a record-only census over the runners' bundle entries.
  const producerAttempt = "${{ needs.full-rust-workspace.outputs.producer-attempt }}";
  assert.deepEqual(original["differential-acceptance"], {
    name: "differential-acceptance",
    "runs-on": "blacksmith-32vcpu-ubuntu-2404",
    "timeout-minutes": 10,
    if: "${{ always() && !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    needs: ["full-rust-workspace", "test-scripts"],
    steps: [
      { uses: "actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd" },
      {
        uses: "actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38",
        with: { "node-version-file": "package.json", "package-manager-cache": false },
      },
      {
        name: "Download product runner evidence",
        "continue-on-error": true,
        uses: "actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c",
        with: {
          pattern: "formatter-api-corpus-${{ github.run_id }}-${{ github.run_attempt }}-*",
          path: ".artifacts/differential-t1",
        },
      },
      {
        name: "Download the full workspace typechecker observation",
        id: "workspace",
        "continue-on-error": true,
        uses: "actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c",
        with: {
          name: `rust-full-workspace-\${{ github.sha }}-${producerAttempt}`,
          path: ".artifacts/rust-full-workspace",
        },
      },
      {
        name: "Record the verified typechecker bundle entry",
        if: "${{ steps.workspace.outcome == 'success' }}",
        "continue-on-error": true,
        env: { SOURCE_SHA: "${{ github.sha }}", PRODUCER_ATTEMPT: producerAttempt },
        run: 'node tests/differential/typechecker-bundle.ts "$SOURCE_SHA" .artifacts/rust-full-workspace "$GITHUB_RUN_ID" "$PRODUCER_ATTEMPT" .artifacts/differential-t1/typechecker/bundle',
      },
      {
        name: "Publish native-only acceptance and zero-fallback census",
        run: "node tests/differential/native-acceptance.ts --out .artifacts/differential-acceptance --bundle-out .artifacts/differential-acceptance/bundle .artifacts/differential-t1",
      },
      {
        uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
        if: "${{ always() }}",
        with: {
          name: "differential-acceptance-t1-${{ github.sha }}-${{ github.run_attempt }}",
          path: ".artifacts/differential-acceptance",
          "if-no-files-found": "error",
          "retention-days": 30,
        },
      },
    ],
  });
  delete original["differential-acceptance"];
  const workspace = original["full-rust-workspace"];
  // The explicit checkout provider extends both full profiles; verify its
  // complete object and exact position before checking the immutable baseline.
  restoreBeforeContentMapperHost(workspace);
  restoreBeforeRuntimeProvisioning(workspace);
  assert.deepEqual(workspace.outputs, {
    "producer-attempt": "${{ steps.workspace.outputs.producer-attempt }}",
  });
  delete workspace.outputs;
  assert.equal(workspace.env.RUST_TEST_THREADS, "4");
  delete workspace.env.RUST_TEST_THREADS;
  const run = workspace.steps.find(
    (step: { name?: string }) => step.name === "Run and inventory every workspace test and doctest",
  );
  assert.equal(run.id, "workspace");
  assert.equal(
    run.run,
    "node tools/support/compat/github/run-rust-workspace-tests.ts --cargo-profile ci --capture-typechecker-workspace",
  );
  delete run.id;
  run.run = "node tools/support/compat/github/run-rust-workspace-tests.ts --cargo-profile ci";
  const report = original["full-rust-report"];
  const download = report.steps.find((step: { uses?: string }) =>
    step.uses?.startsWith("actions/download-artifact@"),
  );
  assert.equal(
    download.with.name,
    "rust-full-workspace-${{ github.sha }}-${{ needs.full-rust-workspace.outputs.producer-attempt }}",
  );
  download.with.name = "rust-full-workspace-${{ github.sha }}-${{ github.run_attempt }}";
  const compare = report.steps.find(
    (step: { name?: string }) =>
      step.name === "Require the requested same-source test and ci inventories",
  );
  assert.deepEqual(compare.env, {
    PRODUCER_ATTEMPT: "${{ needs.full-rust-workspace.outputs.producer-attempt }}",
  });
  assert.equal(
    compare.run,
    'node tools/support/compat/github/rust-workspace-inventory.ts compare .artifacts/rust-full-workspace/workspace-inventory-test.json .artifacts/rust-full-workspace/workspace-inventory-ci.json "$PRODUCER_ATTEMPT"',
  );
  delete compare.env;
  compare.run = compare.run.replace(' "$PRODUCER_ATTEMPT"', "");
  const execution = report.steps.find(
    (step: { name?: string }) => step.name === "Verify complete same-head workspace execution",
  );
  assert.equal(
    execution.env.PRODUCER_ATTEMPT,
    "${{ needs.full-rust-workspace.outputs.producer-attempt }}",
  );
  assert.equal(
    execution.run,
    'node tools/support/compat/github/rust-workspace-inventory.ts verify "$SOURCE_SHA" .artifacts/rust-full-workspace "$PRODUCER_ATTEMPT"',
  );
  delete execution.env.PRODUCER_ATTEMPT;
  execution.run = execution.run.replace(' "$PRODUCER_ATTEMPT"', "");
  assert.deepEqual(report.steps.pop(), {
    name: "Require real workspace typechecker and TS40 observations",
    env: {
      SOURCE_SHA: "${{ github.sha }}",
      PRODUCER_ATTEMPT: "${{ needs.full-rust-workspace.outputs.producer-attempt }}",
    },
    run: 'node tests/differential/typechecker-workspace.ts verify "$SOURCE_SHA" .artifacts/rust-full-workspace "$GITHUB_RUN_ID" "$PRODUCER_ATTEMPT"',
  });
  const portability = original["rust-clippy-portability"].steps.find(
    (step: Step) => step.name === portabilityStep,
  );
  assert.ok(portability);
  assert.equal(normalizePortabilityRun(portability.run), portabilityRun);
  portability.run = portabilityRunBeforeL4;
  restoreFullPlaygroundVrtGate(original["playground-test"]);
  const originalJobs = Object.values(original) as Job[];
  const restoredWildSteps = originalJobs.reduce(
    (count: number, job: Job) => count + restorePinnedWildAction(job.steps ?? []),
    0,
  );
  assert.equal(restoredWildSteps, 5);
  const restoredPins = originalJobs.reduce(
    (count: number, job: Job) => count + restoreRustToolchainPin(job.steps ?? [], "1.99.1"),
    0,
  );
  assert.equal(restoredPins, 1);
  const restoredVpPins = originalJobs.reduce(
    (count: number, job: Job) => count + restoreVpVersionPin(job.steps ?? []),
    0,
  );
  assert.equal(restoredVpPins, 7);
  let restoredFixtureHydrations = 0;
  for (const job of originalJobs) {
    for (const step of job.steps ?? []) {
      if (typeof step.run !== "string") continue;
      const before = step.run;
      step.run = step.run.replace(
        "node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures element-plus",
        "git submodule update --init --force --depth 1 -- tests/_fixtures/_git/element-plus",
      );
      if (step.run !== before) restoredFixtureHydrations += 1;
    }
  }
  assert.equal(restoredFixtureHydrations, 2);
  // #7083 extends the authored allocation gate with its helper-rich witness.
  // The complete 17 job objects otherwise stay in authored order.
  assert.equal(Object.keys(original).length, 17);
  for (const job of originalJobs) {
    for (const step of job.steps ?? []) {
      if (step.uses === "./.github/actions/setup-wild-http-recovery")
        step.uses = "wild-linker/action@0bbbfa5df4380cab8e63cb8505a1ce65e1d10203";
    }
  }
  assert.equal(
    createHash("sha256")
      .update(restoreCiLibraryPaths(JSON.stringify(original)))
      .digest("hex"),
    "f9791086ebe654f600908fdef213a710d68778e8f93d19935ce115af0e32cbd9",
  );
});

void test("the reviewed Full Rust runtime successor rejects missing, moved and altered steps", () => {
  for (const mutate of [
    (job: Job) =>
      job.steps.splice(
        job.steps.findIndex((step) => step.name === runtimeStep.name),
        1,
      ),
    (job: Job) => job.steps.push(structuredClone(runtimeStep)),
    (job: Job) => {
      const index = job.steps.findIndex((step) => step.name === runtimeStep.name);
      job.steps[index] = { ...runtimeStep, run: "node unreviewed-provider.ts" };
    },
    (job: Job) => {
      const index = job.steps.findIndex((step) => step.name === runtimeStep.name);
      job.steps[index] = { ...runtimeStep, "continue-on-error": true };
    },
    (job: Job) => {
      const index = job.steps.findIndex((step) => step.name === runtimeStep.name);
      job.steps.splice(index, 1);
      job.steps.push(structuredClone(runtimeStep));
    },
  ]) {
    const changed = structuredClone(workspace);
    mutate(changed);
    assert.throws(() => restoreBeforeRuntimeProvisioning(changed), assert.AssertionError);
  }
});
