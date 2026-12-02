import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { test } from "node:test";
import { parse } from "yaml";
import { aggregateNeedsResults } from "../../tools/support/compat/github/require-needs-success.ts";
import { sourceInventoryLanes } from "../../tools/support/compat/davinci/source-inventories.ts";
import { checkWorkflowJobSources, readRepoFile, root } from "./support/github-workflows.ts";
const FULL_ONLY =
  "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || inputs.retirement-full }}";
const ALWAYS_FULL_ONLY =
  "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || inputs.retirement-full) }}";
const ROOT_FULL_ONLY =
  "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || needs.iteration-plan.outputs.retirement-full == 'true' }}";
const ROOT_ALWAYS_FULL_ONLY =
  "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || needs.iteration-plan.outputs.retirement-full == 'true') }}";
const CORE = ["fmt-rust", "check-js", "security-audit", "node-engine-compat", "check-vize-apps"];
const PR_JOBS = [
  "iteration-plan",
  "legacy-deletion-guard",
  ...CORE,
  "pr-source-checks",
  "instruction-counts",
  "level-dependency-direction",
];
const FULL_SUITE_JOBS = [
  "nix-flake",
  "vue-parity",
  "test-scripts",
  "editor-extensions",
  "editor-host-smoke",
  "build-js-packages",
  "test-js-packages",
  "full-js-package-tests",
  "full-js-original-project",
  "clippy-and-test",
  "coverage",
  "source-coverage",
  "branch-coverage",
  "playground-test",
];
type Step = Partial<Record<"name" | "if" | "run" | "uses", string>> & {
  "continue-on-error"?: boolean;
  env?: Record<string, string>;
  with?: Record<string, string>;
};
type Job = Partial<Record<"if" | "uses", string>> & {
  needs?: string[] | string;
  outputs?: Record<string, string>;
  steps?: Step[];
  "timeout-minutes"?: number | string;
};
const workflow = parse(checkWorkflowJobSources()) as {
  on?: Record<string, unknown>;
  jobs?: Record<string, Job>;
  concurrency?: { group?: string; "cancel-in-progress"?: boolean };
};
function needs(results: Record<string, string> = {}): Record<string, { result: string }> {
  return Object.fromEntries(PR_JOBS.map((job) => [job, { result: results[job] ?? "success" }]));
}
test("obsolete main validation is cancelled when the branch advances", () => {
  for (const candidate of [workflow]) {
    assert.equal(candidate.concurrency?.["cancel-in-progress"], true);
    assert.match(
      candidate.concurrency?.group ?? "",
      /github\.event\.pull_request\.number \|\| github\.ref/,
    );
    if (candidate === workflow) {
      assert.match(candidate.concurrency?.group ?? "", /format\('full-\{0\}', github\.sha\)/);
    } else {
      assert.doesNotMatch(candidate.concurrency?.group ?? "", /github\.sha/);
    }
  }
});
test("source gates cover iteration events while full qualification runs on schedule or dispatch", () => {
  assert.ok(workflow.on?.pull_request);
  assert.deepEqual(workflow.on?.merge_group, {
    types: ["checks_requested"],
    branches: ["main"],
  });
  assert.ok(workflow.on?.push);
  assert.ok(workflow.on?.schedule);
  assert.ok(Object.hasOwn(workflow.on ?? {}, "workflow_dispatch"));
  assert.deepEqual(workflow.jobs?.["test-report"]?.needs, PR_JOBS);
  assert.equal(
    workflow.jobs?.["test-report"]?.if,
    "${{ always() && (github.event_name == 'pull_request' || github.event_name == 'merge_group') }}",
  );
  for (const job of CORE) {
    assert.equal(workflow.jobs?.[job]?.if, undefined, `${job} must run on pull requests`);
  }
  for (const job of FULL_SUITE_JOBS) {
    assert.equal(
      workflow.jobs?.[job]?.if,
      job === "source-coverage"
        ? "${{ github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && !(inputs.release-qualification && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v')))) || needs.iteration-plan.outputs.retirement-full == 'true' }}"
        : job === "clippy-and-test" || job === "test-js-packages"
          ? ALWAYS_FULL_ONLY
          : job === "test-scripts"
            ? "${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || inputs.retirement-full) }}"
            : ["nix-flake", "vue-parity", "coverage"].includes(job)
              ? ROOT_FULL_ONLY
              : FULL_ONLY,
    );
  }
  assert.equal(workflow.jobs?.["nix-flake"]?.if, ROOT_FULL_ONLY);
  assert.equal(
    workflow.jobs?.["semver-checks"]?.if,
    "${{ github.event_name == 'workflow_dispatch' && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v')) }}",
  );
  const reportSteps = workflow.jobs?.["test-report"]?.steps ?? [];
  const aggregate = reportSteps.find((step) => step.name === "Require every needed job to succeed");
  assert.ok(aggregate);
  assert.equal(
    aggregate.run,
    "node tools/support/compat/github/require-needs-success.ts --check-report",
  );
  assert.equal(aggregate["continue-on-error"], undefined);
  assert.deepEqual(
    reportSteps.slice(reportSteps.indexOf(aggregate) + 1).map((step) => step["continue-on-error"]),
    [true, true],
  );
  const commands = (job: string) =>
    (workflow.jobs?.[job]?.steps ?? []).map((step) => step.run ?? "").join("\n");
  const checkSteps = workflow.jobs?.["check-js"]?.steps ?? [];
  assert.equal(
    checkSteps.find((step) => step.name === "Check fast JS/TS")?.if,
    "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.event_name == 'push' }}",
  );
  assert.equal(checkSteps.find((step) => step.name === "Check JS/TS")?.if, ROOT_FULL_ONLY);
  const inventory = checkSteps.find((step) => step.name === "Check Davinci source inventories");
  assert.ok(inventory);
  assert.equal(inventory.if, ROOT_FULL_ONLY);
  assert.equal(inventory.uses, "./.github/actions/check-level-inventories");
  const inventoryAction = parse(
    readRepoFile(".github", "actions", "check-level-inventories", "action.yml"),
  ) as {
    runs: { using: string; steps: NonNullable<Job["steps"]> };
  };
  assert.equal(inventoryAction.runs.using, "composite");
  const validate = inventoryAction.runs.steps.find(
    (step) => step.name === "Check Davinci source inventories",
  );
  assert.equal(validate?.run, "node tools/support/compat/davinci/source-inventories.ts");
  // The same six checks, in the same order within each dependent lane.
  assert.deepEqual(
    sourceInventoryLanes.flat().map((args) => `node ${args.join(" ")}`),
    [
      "node tools/support/compat/davinci/croquis-consumers.ts --check",
      "node tools/support/compat/davinci/consumer-migration-surfaces.ts --check",
      "node tools/support/compat/davinci/lint-substrate.ts --check",
      "node --test tests/tooling/davinci-storage-policy.test.ts",
      "node tools/support/compat/davinci/generated-ledgers.ts --write",
      "node tools/support/compat/davinci/generated-ledgers.ts --check",
    ],
  );
  assert.ok(
    checkSteps.indexOf(inventory) <
      checkSteps.findIndex((step) => step.uses === "./.github/actions/setup-js-check-runtime"),
    "inventory checks must fail before the heavy JS check setup",
  );
  const ledgerUpload = inventoryAction.runs.steps.find(
    (step) => step.name === "Upload generated Davinci ledgers",
  );
  assert.equal(ledgerUpload?.with?.name, "davinci-generated-ledgers");
  assert.equal(ledgerUpload?.with?.path, "artifacts/davinci-ledgers/");
  assert.equal(ledgerUpload?.with?.["if-no-files-found"], "error");
  assert.equal(ledgerUpload?.with?.["retention-days"], 14);
  assert.equal(ledgerUpload?.if, "${{ always() }}");
  const smallNodeCases = readAutomationPrograms(
    ".github",
    "actions",
    "test-small-node-cases",
    "action.yml",
  );
  assert.match(smallNodeCases, /vp run --workspace-root check:iteration/);
  assert.match(commands("check-js"), /vp run --workspace-root check:ci/);
  const appAction = parse(
    readAutomationPrograms(".github", "actions", "check-vize-apps", "action.yml"),
  ) as {
    runs: { using: string; steps: NonNullable<Job["steps"]> };
  };
  assert.equal(appAction.runs.using, "composite");
  const appSteps = appAction.runs.steps;
  assert.ok(appSteps.some((step) => /cargo build --profile ci -p vize/.test(step.run ?? "")));
  const configExports = appSteps.findIndex((step) => step.name === "Build public Vue config APIs");
  const configBuild = appSteps[configExports]?.run;
  assert.equal(configBuild, "(cd npm/cli && vp pack) && (cd npm/builder/vite && vp pack)");
  assert.doesNotMatch(
    configBuild,
    /vp run|rust-script|generate:rule-types|build:native|cargo build/,
  );
  assert.match(
    readRepoFile("examples", "vite-musea", "vite.config.ts"),
    /from ["']@vizejs\/vite-plugin\/vite-plus["']/,
    "the app config must exercise the public consumer API",
  );
  assert.ok(
    configExports >= 0 &&
      configExports < appSteps.findIndex((step) => step.name === "Check Vize app fixtures") &&
      configExports <
        appSteps.findIndex(
          (step) => step.name === "Lint authored source with the opinionated preset",
        ),
    "both source lint and app checks must use the genuine built CLI and Vite config APIs",
  );
  const appCommands = appSteps.map((step) => step.run ?? "").join("\n");
  assert.equal([...appCommands.matchAll(/cargo build --profile ci -p vize/g)].length, 1);
  assert.match(appCommands, /tests\/differential\/build-receipt\.ts/);
  assert.match(appCommands, /sudo install -m 0755 target\/ci\/vize/);
  assert.doesNotMatch(appCommands, /build:native|build:runtime|build:all/);
  assert.match(
    readAutomationPrograms(".github", "actions", "test-full-tooling", "action.yml"),
    /vp run --workspace-root test:scripts/,
  );
  const history = parse(
    readAutomationPrograms(".github", "actions", "test-js-packages-with-history", "action.yml"),
  ) as { runs: { steps: Array<{ run?: string }> } };
  const jsTestCommands = history.runs.steps.map((step) => step.run ?? "").join("\n");
  assert.match(jsTestCommands, /vp run --workspace-root test:js/);
  assert.match(jsTestCommands, /node npm\/linter\/oxlint\/scripts\/check-project-transport\.mjs/);
  assert.match(commands("rust-clippy-portability"), /cargo clippy --workspace/);
  assert.equal(
    workflow.jobs?.["rust-native-differential"]?.steps?.find((step) => step.name === "Test")?.uses,
    "./.github/actions/test-rust-workspace-differential",
  );
  assert.match(commands("rust-davinci-allocations"), /cargo bench -p vize_l1_to_l2/);
  assert.match(commands("branch-coverage"), /coverage:source:branch/);
  assert.match(commands("playground-test"), /test:browser/);
  assert.deepEqual(workflow.jobs?.["playground-test"]?.needs, ["build-js-packages"]);
});
test("input selection gates work inside required jobs and keeps the planner dependency", () => {
  const planner = workflow.jobs?.["iteration-plan"];
  assert.ok(planner);
  assert.equal(
    planner.steps?.find((step) => step.name === "Select product and dependency checks")?.run,
    "node tools/support/compat/github/plan-check-inputs.ts",
  );
  assert.ok(planner.steps?.some((step) => step.uses?.startsWith("actions/setup-node@")));
  for (const [jobName, output, command] of [
    ["security-audit", "dependencies", "node tools/ci/commands/npm-audit-retry.ts"],
    ["node-engine-compat", "engines", "node --test tests/tooling/node-engine-matrix.test.ts"],
    ["check-vize-apps", "apps", "./.github/actions/check-vize-apps"],
  ]) {
    assert.equal(planner.outputs?.[output], `\${{ steps.plan.outputs.${output} }}`);
    const job = workflow.jobs?.[jobName];
    assert.ok(job);
    assert.equal(job.if, undefined, `${jobName} must always report its selected-input result`);
    assert.equal(job.needs, "iteration-plan", `${jobName} requires a successful planner`);
    const check = job.steps?.find((step) => {
      const invocation = step.run ?? step.uses ?? "";
      return jobName === "node-engine-compat"
        ? step.uses === "./.github/actions/test-small-node-cases"
        : invocation.startsWith(command);
    });
    assert.ok(check, `${jobName} must keep its product check`);
    if (jobName === "node-engine-compat") assert.equal(check.with?.suite, "node-engine", command);
    assert.equal(check.if, `\${{ needs.iteration-plan.outputs.${output} == 'true' }}`);
    assert.ok(
      job.steps?.some(
        (step) => step.if === `\${{ needs.iteration-plan.outputs.${output} != 'true' }}`,
      ),
      `${jobName} must report unchanged inputs`,
    );
  }
});
test("report fails closed when any required check or its planner fails or skips", () => {
  assert.equal(aggregateNeedsResults(needs()).exitCode, 0);
  for (const job of PR_JOBS) {
    for (const result of ["failure", "cancelled", "skipped", "unknown"]) {
      const decision = aggregateNeedsResults(needs({ [job]: result }));
      assert.equal(decision.exitCode, 1);
      assert.ok(decision.message.includes(`${job}: ${result}`));
    }
    assert.throws(() => aggregateNeedsResults({ ...needs(), [job]: {} }), /reported no result/);
  }
  assert.throws(() => aggregateNeedsResults({}), /needs context is empty/);
});
test("report CLI propagates required check and planner failures", () => {
  const script = "tools/support/compat/github/require-needs-success.ts";
  const run = (results: Record<string, string>) =>
    spawnSync(process.execPath, [script], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, NEEDS_JSON: JSON.stringify(needs(results)) },
    });
  assert.equal(run({}).status, 0);
  for (const job of ["iteration-plan", "check-vize-apps"]) {
    const command = run({ [job]: "failure" });
    assert.equal(command.status, 1);
    assert.ok(command.stderr.includes(`${job}: failure`));
  }
});
test("full JS qualification retains independent native builds and strictly gates all full events", () => {
  const full = workflow.jobs?.["full-js-report"];
  assert.ok(full);
  assert.equal(full.if, ROOT_ALWAYS_FULL_ONLY);
  const fullJobs = ["iteration-plan", "full-qualification", "check-js", "instruction-counts"];
  assert.deepEqual(full.needs, fullJobs);
  const callee = parse(readRepoFile(".github", "workflows", "full-qualification.yml")) as {
    jobs: Record<string, Job & { "continue-on-error"?: boolean }>;
  };
  for (const id of ["test-js-packages", "build-js-packages", "test-scripts", "full-source-cli"]) {
    assert.ok(callee.jobs[id], `missing transitive original full dependency ${id}`);
    assert.notEqual(callee.jobs[id]["continue-on-error"], true, id);
  }
  const caller = full.steps?.at(-1);
  assert.equal(caller?.uses, "./.github/actions/report-full-js-qualification");
  assert.deepEqual(caller?.with, { "needs-json": "${{ toJSON(needs) }}" });
  const report = parse(
    readRepoFile(".github", "actions", "report-full-js-qualification", "action.yml"),
  ) as {
    inputs: Record<string, { required?: boolean }>;
    runs: { using: string; steps: NonNullable<Job["steps"]> };
  };
  assert.equal(report.inputs["needs-json"].required, true);
  assert.equal(report.runs.using, "composite");
  const gate = report.runs.steps.at(-1);
  assert.ok(gate?.run);
  assert.deepEqual(gate.env, { NEEDS_JSON: "${{ inputs.needs-json }}" });
  assert.equal(gate?.run, "node tools/support/compat/github/require-needs-success.ts");
  const setup = report.runs.steps.find((step) => step.uses?.startsWith("voidzero-dev/setup-vp@"));
  assert.ok(setup);
  assert.deepEqual(setup.with, {
    version: "1.8.0",
    "node-version-file": "package.json",
    cache: false,
    "run-install": false,
  });
  assert.ok(report.runs.steps.indexOf(setup) < report.runs.steps.indexOf(gate));
  const testJob = workflow.jobs?.["test-js-packages"];
  const producers = ["full-js-package-tests", "full-js-original-project"];
  assert.deepEqual(testJob?.needs, producers);
  const packageGate = testJob?.steps?.at(-1);
  assert.equal(
    packageGate?.run,
    "node tools/support/compat/github/require-needs-success.ts --full-js-packages",
  );
  assert.deepEqual(packageGate?.env, { NEEDS_JSON: "${{ toJSON(needs) }}" });
  for (const [id, partition] of [
    ["full-js-package-tests", "${{ matrix.group }}"],
    ["full-js-original-project", "original-project"],
  ]) {
    const history = workflow.jobs?.[id]?.steps?.find(
      (step) => step.uses === "./.github/actions/test-js-packages-with-history",
    );
    assert.equal(history?.if, "${{ !cancelled() }}");
    assert.deepEqual(history?.with, { partition });
    assert.equal(history?.run, undefined);
  }
  for (const job of [
    ...producers.map((id) => workflow.jobs?.[id]),
    workflow.jobs?.["build-js-packages"],
  ]) {
    assert.ok(job);
    assert.equal(job.needs, undefined, "each exact-source job owns its physical native build");
    assert.ok(job.steps?.some((step) => step.uses?.startsWith("actions/checkout@")));
    assert.equal(
      job.steps?.some((step) => step.uses?.startsWith("actions/download-artifact@")),
      false,
      "a shared CI addon cannot substitute for the debug history producer",
    );
  }
  const allSucceeded = Object.fromEntries(fullJobs.map((job) => [job, { result: "success" }]));
  assert.equal(aggregateNeedsResults(allSucceeded).exitCode, 0);
  for (const job of fullJobs) {
    for (const result of ["failure", "cancelled", "skipped", "unknown"]) {
      const observed = { ...allSucceeded, [job]: { result } };
      assert.equal(aggregateNeedsResults(observed).exitCode, 1, `${job}: ${result}`);
      const command: SpawnSyncReturns<string> = spawnSync(
        process.execPath,
        [gate.run.split(" ")[1]],
        {
          cwd: root,
          encoding: "utf8",
          env: { ...process.env, NEEDS_JSON: JSON.stringify(observed) },
        },
      );
      assert.equal(command.status, 1, `${command.stderr}\n${command.stdout}`);
      assert.ok(command.stderr.includes(`${job}: ${result}`));
    }
  }
});
test("slow suites use schedules or explicit dispatch without starting on PRs", () => {
  const pushOrDispatch = ["07-incremental.yml"];
  const scheduledOrDispatch = [
    "03-source-comparison.yml",
    "03-check-gate.yml",
    "04-content-mapper-conformance.yml",
    "07-reference-backends.yml",
    "03-lsp-resources.yml",
    "10-app-e2e.yml",
    "05-editor-conformance.yml",
    "10-fresco.yml",
    "11-fuzz.yml",
    "11-miri.yml",
    "03-tool-comparison.yml",
    "03-vue-benchmarks.yml",
  ];
  for (const name of [
    ...pushOrDispatch,
    ...scheduledOrDispatch,
    "03-criterion.yml",
    "pkg-pr-new.yml",
  ]) {
    const events =
      (parse(readRepoFile(".github", "workflows", name)) as { on?: Record<string, unknown> }).on ??
      {};
    assert.equal(Object.hasOwn(events, "pull_request"), false, name);
    assert.equal(Object.hasOwn(events, "workflow_dispatch"), true, name);
    if (pushOrDispatch.includes(name)) assert.equal(Object.hasOwn(events, "push"), true, name);
    if (scheduledOrDispatch.includes(name))
      assert.equal(Object.hasOwn(events, "schedule"), true, name);
    if (scheduledOrDispatch.includes(name) || name === "pkg-pr-new.yml")
      assert.equal(Object.hasOwn(events, "push"), false, name);
  }
  // The browser-oracle host takes pull requests only for its path-selected
  // oracles; the full parser oracle stays on pushes and dispatch.
  const oracles = parse(readRepoFile(".github", "workflows", "06-browser-oracles.yml")) as {
    on: Record<string, unknown>;
    jobs: Record<string, { if?: string; needs?: string }>;
  };
  assert.equal(Object.hasOwn(oracles.on, "push"), true);
  assert.equal(Object.hasOwn(oracles.on, "workflow_dispatch"), true);
  assert.equal(oracles.jobs["chromium-oracle"]?.if, "github.event_name != 'pull_request'");
  for (const job of ["special-text", "first-newline", "scoped-cascade"]) {
    assert.equal(oracles.jobs[job]?.needs, "changes", job);
    assert.match(
      oracles.jobs[job]?.if ?? "",
      new RegExp(`needs\\.changes\\.outputs\\.${job} == 'true'`),
      job,
    );
  }
});
