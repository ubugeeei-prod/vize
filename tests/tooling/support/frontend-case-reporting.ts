import { requireComposedGate } from "./composed-report-contract.ts";
import { restoreCiLibraryPaths } from "./ci-library-paths.ts";
import { readToolingProgram } from "./program-path.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";

type Step = { name?: string; run?: string; [key: string]: unknown };
type Job = { steps?: Step[]; [key: string]: unknown };

function restoreMaximumRunner(job: Job, original: Job): void {
  if (job["runs-on"] === original["runs-on"]) return;
  assert.equal(original["runs-on"], "ubuntu-24.04");
  assert.equal(job["runs-on"], "blacksmith-32vcpu-ubuntu-2404");
  job["runs-on"] = original["runs-on"];
}

function selectedStep(job: Job, name: string): { index: number; step: Step } {
  const matches = (job.steps ?? []).flatMap((step, index) =>
    step.name === name ? [{ index, step }] : [],
  );
  assert.equal(matches.length, 1, name);
  return matches[0];
}

export function restoreHistoryToolchainSelection(job: Job, original: Job) {
  const source = fs.readFileSync(
    new URL("../native-history-toolchain.test.ts", import.meta.url),
    "utf8",
  );
  const programImport = 'import { readToolingProgram } from "./support/program-path.ts";\n';
  const programRead = 'readToolingProgram("process/exit-success.sh")';
  assert.equal(source.split(programImport).length, 2);
  assert.equal(source.split(programRead).length, 2);
  // Reconstruct the archived test with the exact bytes its executable receives.
  const archived = source
    .replace(programImport, "")
    .replace(programRead, () => JSON.stringify(readToolingProgram("process/exit-success.sh")));
  assert.equal(
    createHash("sha256").update(archived).digest("hex"),
    "da230fd0bc5a8d51005578d8c2d1c437fc3b0bd85216c6c6cdc952928bc8c3c0",
  );
  const previous = selectedStep(original, "Test CI selection when its inputs change").step;
  const previousRun = previous.run;
  assert(typeof previousRun === "string");
  const marker = "tests/tooling/native-history-profile.test.ts";
  assert.equal(previousRun.split(marker).length, 2);
  const reviewed = previousRun.replace(
    marker,
    `${marker} tests/tooling/native-history-toolchain.test.ts`,
  );
  const current = selectedStep(job, "Test CI selection when its inputs change").step;
  assert.equal(current.id, "cases");
  assert.deepEqual(current.env, { TEST_CASES_JOB: "CI selection tests" });
  const reporter =
    'node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=./tools/support/compat/github/test-case-reporter.ts --test-reporter-destination="$RUNNER_TEMP/test-cases-ci-selection.json" ';
  const currentRun = current.run;
  assert(typeof currentRun === "string");
  assert.equal(currentRun.replace(reporter, "node --test "), reviewed);
  current.run = previousRun;
  delete current.id;
  delete current.env;
  assert.deepEqual(current, previous);
  const steps = job.steps;
  assert(steps);
  const kernel = steps.flatMap((step, index) =>
    step.name === "Retain complete kernel prefix unit observations" ? [{ step, index }] : [],
  );
  if (kernel.length > 0) {
    assert.equal(kernel.length, 1, "one exact kernel observation artifact");
    const retained = kernel[0];
    const cases = selectedStep(job, "Upload CI selection test cases");
    assert.equal(
      retained.index,
      cases.index + 1,
      "kernel observations follow original case upload",
    );
    assert.deepEqual(retained.step, {
      name: "Retain complete kernel prefix unit observations",
      if: "${{ !cancelled() && steps.cases.outcome != 'skipped' }}",
      uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
      with: {
        name: "kernel-prefix-unit-${{ github.run_id }}-${{ github.run_attempt }}",
        path: "target/ci-evidence/kernel-prefix/",
        "if-no-files-found": "error",
        "retention-days": 14,
      },
    });
    steps.splice(retained.index, 1);
  }
  const upload = selectedStep(job, "Upload CI selection test cases");
  assert.equal(upload.index, steps.indexOf(current) + 1);
  assert.deepEqual(upload.step, {
    name: "Upload CI selection test cases",
    if: "${{ !cancelled() && steps.cases.outcome != 'skipped' }}",
    uses: "actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
    with: {
      name: "test-cases-ci-selection-${{ github.run_attempt }}",
      path: "${{ runner.temp }}/test-cases-ci-selection.json",
      "if-no-files-found": "error",
      "retention-days": 90,
    },
  });
  steps.splice(upload.index, 1);
}

function restoreSmallNodeAction(
  job: Job,
  original: Job,
  name: string,
  withInputs: Record<string, string>,
) {
  const current = selectedStep(job, name);
  const previous = selectedStep(original, name).step;
  const previousRun = previous.run;
  assert(typeof previousRun === "string");
  const { run: _run, ...unchanged } = previous;
  assert.deepEqual(current.step, {
    ...unchanged,
    uses: "./.github/actions/test-small-node-cases",
    with: withInputs,
  });
  assert(job.steps);
  job.steps[current.index] = structuredClone(previous);
}

export function restoreCheckJsCasePacket(job: Job, original: Job) {
  const steps = job.steps;
  assert(steps);
  const install = steps.findIndex((step) => step.name === "Install JS dependencies");
  assert(install >= 0);
  // The generator check came later, with the ush compiler that it needs, and
  // the byte-custody check after it.
  assert.deepEqual(steps.slice(install + 1, install + 4), [
    { name: "Install ush", uses: "./.github/actions/setup-ush" },
    {
      name: "Check Pkl repository configuration",
      run: "node tools/commands/generate/repository-config.ts --check",
    },
    {
      name: "Check byte custody",
      run: restoreCiLibraryPaths("node tools/ci/commands/byte-custody.ts --check"),
    },
  ]);
  steps.splice(install + 1, 3);
  restoreSmallNodeAction(job, original, "Check fast JS/TS", {
    suite: "check-js",
    job: "check-js",
    packet: "check-js",
  });
}

export function restoreNodeEngineCasePacket(job: Job, original: Job) {
  restoreSmallNodeAction(job, original, "Check package engine matrix", {
    suite: "node-engine",
    job: "node-engine-compat (${{ matrix.node-version }})",
    packet: "node-engine-${{ matrix.node-version }}",
  });
}

// #14848 splits Canon into matrix groups; non-Canon lanes keep these labels.
const nativeGroupLabel =
  "${{ matrix.group && matrix.group != 'all' && format('/{0}', matrix.group) || '' }}";
const nativeGroupSuffix =
  "${{ matrix.group && matrix.group != 'all' && format('-{0}', matrix.group) || '' }}";

export function restoreNativeRuntimeCasePacket(job: Job, original: Job) {
  assert.equal(job.name, "Native runtime (${{ matrix.lane }}" + nativeGroupLabel + ")");
  job.name = original.name;
  assert.deepEqual(job.env, {
    ...(original.env as Record<string, string>),
    TEST_CASES_JOB: "Native runtime (${{ matrix.lane }}" + nativeGroupLabel + ")",
    VIZE_TEST_CASES: "test-cases-native-${{ matrix.lane }}" + nativeGroupSuffix + ".json",
  });
  job.env = structuredClone(original.env);
  const steps = job.steps;
  assert(steps);
  const canon = selectedStep(job, "Test native typechecker ownership and projection laws").step;
  assert.deepEqual(canon.with, { group: "${{ matrix.group || 'all' }}" });
  delete canon.with;
  const additions = [
    {
      name: "Prepare native runtime test case capture",
      if: "${{ matrix.lane != 'none' }}",
      env: { VIZE_NATIVE_CASE_GROUP: nativeGroupSuffix },
      run: 'node tools/support/compat/github/job-test-cases.ts setup "$RUNNER_TEMP/native-test-cases-${{ matrix.lane }}$VIZE_NATIVE_CASE_GROUP"',
    },
    {
      name: "Collect and upload native runtime test cases",
      if: "${{ !cancelled() && matrix.lane != 'none' }}",
      uses: "./.github/actions/collect-job-test-cases",
      with: {
        artifact:
          "test-cases-native-${{ matrix.lane }}" + nativeGroupSuffix + "-${{ github.run_attempt }}",
      },
    },
  ];
  for (const expected of additions) {
    const selected = selectedStep(job, expected.name);
    assert.deepEqual(selected.step, expected);
    steps.splice(selected.index, 1);
  }
  const verify = selectedStep(job, "Verify configured native runtime toolchain").step;
  const namedFilter = '-f "$VIZE_CI_FILES/../shared/rust-host-triple.sed"';
  const filter = fs.readFileSync(
    new URL("../../../tools/ci/lib/scripts/rust-host-triple.sed", import.meta.url),
    "utf8",
  );
  assert.equal(filter, "s/^host: //p\n");
  assert.equal(verify.run?.split(namedFilter).length, 2);
  verify.run = verify.run!.replace(namedFilter, "'" + filter.trimEnd() + "'");
  assert.deepEqual(job, original);
}

// #11652 posts the PR test report after the unchanged gate; invert exactly that.
const testReportSteps = [
  {
    name: "Download test case reports",
    id: "cases",
    if: "${{ !cancelled() }}",
    "continue-on-error": true,
    uses: "actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c",
    with: { pattern: "test-cases-*", path: "${{ runner.temp }}/test-cases" },
  },
  {
    name: "Report test results",
    if: "${{ !cancelled() }}",
    "continue-on-error": true,
    env: {
      GITHUB_TOKEN: "${{ github.token }}",
      TEST_REPORT_GATE: "${{ steps.gate.outcome }}",
      TEST_REPORT_CASES: "${{ steps.cases.outcome }}",
      TEST_REPORT_CASES_DIR: "${{ runner.temp }}/test-cases",
      TEST_REPORT_HEAD_SHA:
        "${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha }}",
      TEST_REPORT_PR_NUMBER:
        "${{ github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.number || '' }}",
    },
    run: "node tools/support/compat/github/comment-test-report.ts",
  },
];

export function restoreTestReportComment(
  workflow: { jobs: Record<string, Job> },
  original: { jobs: Record<string, Job> },
) {
  const before = original.jobs["test-report"];
  requireComposedGate(workflow);
  const composed = workflow.jobs["test-report"].steps?.find((step) => step.id === "gate");
  assert(composed);
  // Only the authenticated composed entrypoint is reversed for this historical witness.
  composed.run = "node tools/support/compat/github/require-needs-success.ts --check-report";
  restoreMaximumRunner(workflow.jobs["test-report"], before);
  const steps = before.steps ?? [];
  const gate = steps.at(-1);
  assert.equal(gate?.name, "Require every needed job to succeed");
  assert.deepEqual(workflow.jobs["test-report"], {
    ...before,
    permissions: { ...(before.permissions as Record<string, string>), "pull-requests": "write" },
    steps: [...steps.slice(0, -1), { ...gate, id: "gate" }, ...testReportSteps],
  });
  workflow.jobs["test-report"] = structuredClone(before);
}

export function restoreToolingCasePacketJob(
  workflow: { jobs: Record<string, Job> },
  original: { jobs: Record<string, Job> },
) {
  const before = original.jobs["affected-tooling"];
  const steps = before.steps ?? [];
  const worker = steps.at(-1);
  assert.equal(worker?.uses, "./.github/actions/test-affected-tooling");
  assert.deepEqual(workflow.jobs["affected-tooling"], {
    ...before,
    steps: [
      ...steps.slice(0, -1),
      {
        ...worker,
        with: { ...(worker.with as Record<string, string>), job: before.name },
      },
    ],
  });
  workflow.jobs["affected-tooling"] = structuredClone(before);
}
