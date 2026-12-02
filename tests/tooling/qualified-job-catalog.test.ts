import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { QualifiedSourceIdentity } from "../differential/qualified-source-schema.ts";
import { buildQualifiedJobCatalog } from "../../tools/support/compat/github/qualified-job-catalog.ts";
import { staticMatrix } from "../../tools/support/compat/github/qualified-job-plans.ts";
import {
  callBindings,
  jobContracts,
} from "../../tools/support/compat/github/qualified-job-contracts.ts";
import {
  approvedInputs,
  assertJobContracts,
  jobSelected,
  workflowInputs,
  type JobPolicyContext,
} from "../../tools/support/compat/github/qualified-job-policy.ts";
import { RUST_TEST_COHORTS } from "../../tools/support/compat/github/rust-test-cohorts.ts";
import { testedPackageGroups } from "../../tools/config/vite-plus/tested-package-groups.ts";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
function identity(cwd: string, event: QualifiedSourceIdentity["event"]): QualifiedSourceIdentity {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const sha = git("rev-parse", "HEAD");
  return {
    repository: "ubugeeei-prod/vize",
    sourceRevision: sha,
    sourceTree: git("rev-parse", "HEAD^{tree}"),
    workflowPath: ".github/workflows/check.yml",
    workflowRef: "ubugeeei-prod/vize/.github/workflows/check.yml@refs/heads/main",
    workflowSha: sha,
    event,
    runId: 1,
    runAttempt: 1,
  };
}

const fullContext: JobPolicyContext = {
  event: "merge_group",
  retirementFull: true,
  deletionAudit: false,
  releaseQualification: false,
  releaseRef: false,
  inputs: { "retirement-full": true },
  tooling: false,
  canonical: false,
  nuxt: false,
};

test("optional reusable inputs use GitHub typed defaults without forgiving required source inputs", () => {
  assert.deepEqual(
    workflowInputs(
      {
        namespace: { type: "string" },
        enabled: { type: "boolean" },
        count: { type: "number" },
        explicit: { type: "string", default: "set" },
      },
      {},
    ),
    { namespace: "", enabled: false, count: 0, explicit: "set" },
  );
  const namespace = { "qualification-namespace": { type: "string" } };
  assert.deepEqual(
    approvedInputs(
      { "qualification-namespace": "${{ inputs.qualification-namespace }}" },
      workflowInputs(namespace, {}),
      {},
      fullContext,
      "a".repeat(40),
    ),
    { "qualification-namespace": "" },
  );
  assert.deepEqual(workflowInputs(namespace, { "qualification-namespace": "-retirement-full" }), {
    "qualification-namespace": "-retirement-full",
  });
  assert.throws(
    () => workflowInputs({ required: { type: "string", required: true } }, {}),
    /unresolved required source input/,
  );
  assert.deepEqual(workflowInputs({ receipt: { type: "string", required: true } }, {}, true), {});
  assert.throws(() => workflowInputs({ invalid: { type: "object" } }, {}), /unreviewed input type/);
  assert.throws(
    () => workflowInputs({ invalid: { type: "boolean", default: "false" } }, {}),
    /untyped input default/,
  );
});

test("qualification matrix expansion retains axes and GitHub include/exclude semantics", () => {
  assert.deepEqual(
    staticMatrix({
      os: ["linux", "windows"],
      node: [22, 24],
      exclude: [{ os: "windows", node: 22 }],
      include: [
        { os: "linux", browser: true },
        { os: "macos", node: 24 },
      ],
    }),
    [
      { os: "linux", node: 22, browser: true },
      { os: "linux", node: 24, browser: true },
      { os: "windows", node: 24 },
      { os: "macos", node: 24 },
    ],
  );
  assert.deepEqual(
    staticMatrix({
      include: [
        { lane: "first", windows: false },
        { lane: "second", windows: true },
      ],
    }),
    [
      { lane: "first", windows: false },
      { lane: "second", windows: true },
    ],
  );
  for (const matrix of [
    "${{ fromJSON(untrusted) }}",
    { lane: [] },
    { lane: "${{ fromJSON(untrusted) }}" },
    { lane: ["${{ untrusted }}"] },
    { include: [{ lane: "fixed", hidden: "${{ untrusted }}" }] },
  ])
    assert.throws(() => staticMatrix(matrix));
});

test("source policy refuses missing jobs, unknown conditions and foreign reusable calls", () => {
  const file = ".github/workflows/pr-source-checks.yml";
  const original = Object.fromEntries(
    Object.entries(jobContracts[file]).map(([id, contract]) => [
      id,
      {
        ...(contract.condition ? { if: contract.condition } : {}),
        ...(contract.uses ? { uses: contract.uses } : {}),
        ...(callBindings[`${file}/${id}`] ? { with: callBindings[`${file}/${id}`] } : {}),
      },
    ]),
  );
  assert.doesNotThrow(() => assertJobContracts(file, original));
  const missing = structuredClone(original);
  delete missing["canonical-corpus"];
  assert.throws(() => assertJobContracts(file, missing), /changed source jobs/);
  assert.throws(
    () => assertJobContracts(file, { ...original, injected: {} }),
    /changed source jobs/,
  );
  const condition = structuredClone(original);
  condition["canonical-corpus"].if = "${{ true }}";
  assert.throws(() => assertJobContracts(file, condition), /unreviewed source condition/);
  const foreign = structuredClone(original);
  foreign["canonical-corpus"].uses = "outsider/repo/workflow.yml@main";
  assert.throws(() => assertJobContracts(file, foreign), /changed reusable call/);
  const mutedRust = structuredClone(original);
  mutedRust["pr-rust-source"].with!["run-rust"] = false;
  assert.throws(() => assertJobContracts(file, mutedRust), /changed reusable inputs/);
  assert.throws(() => jobSelected("${{ true || unknown() }}", fullContext), /unreviewed condition/);
});

test("full and release conditions keep explicit skipped wrapper policy", () => {
  const full =
    "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' || inputs.retirement-full }}";
  assert.equal(jobSelected(full, fullContext), true);
  assert.equal(jobSelected(full, { ...fullContext, inputs: {} }), false);
  const pr = "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}";
  assert.equal(jobSelected(pr, fullContext), true);
  assert.equal(jobSelected(pr, { ...fullContext, event: "schedule" }), false);
  const semver = jobContracts[".github/workflows/check.yml"]["semver-checks"].condition!;
  assert.equal(
    jobSelected(semver, { ...fullContext, event: "workflow_dispatch", releaseRef: true }),
    true,
  );
  assert.equal(jobSelected(semver, { ...fullContext, event: "schedule", releaseRef: true }), false);
  const sourceCoverage = jobContracts[".github/workflows/check.yml"]["source-coverage"].condition!;
  assert.equal(
    jobSelected(sourceCoverage, {
      ...fullContext,
      event: "workflow_dispatch",
      releaseRef: true,
      releaseQualification: true,
    }),
    false,
  );
  const audit = jobContracts[".github/workflows/check.yml"]["level-deletion-audit"].condition!;
  for (const event of ["merge_group", "schedule", "workflow_dispatch"] as const) {
    for (const deletionAudit of [false, true]) {
      assert.equal(
        jobSelected(audit, { ...fullContext, event, retirementFull: false, deletionAudit }),
        event === "workflow_dispatch" && deletionAudit,
      );
    }
  }
});

test("reusable inputs cannot turn receipt observations into source selection authority", () => {
  assert.deepEqual(
    approvedInputs(
      { "retirement-full": "${{ needs.iteration-plan.outputs.retirement-full == 'true' }}" },
      {},
      {},
      fullContext,
      "a".repeat(40),
    ),
    { "retirement-full": true },
  );
  assert.throws(
    () =>
      approvedInputs(
        { full: "${{ needs.foreign.outputs.success }}" },
        {},
        {},
        fullContext,
        "a".repeat(40),
      ),
    /unreviewed reusable input/,
  );
  assert.throws(() =>
    approvedInputs({ full: "${{ inputs.missing }}" }, {}, {}, fullContext, "a".repeat(40)),
  );
});

test("ordinary PR and non-retirement queue subsets cannot request the full source role", () => {
  const identity = { event: "pull_request" } as unknown as QualifiedSourceIdentity;
  assert.throws(
    () =>
      buildQualifiedJobCatalog({
        repoRoot: ".",
        identity,
        retirementFull: false,
        releaseQualification: false,
        compareRustTestProfile: false,
      }),
    /ordinary PR subsets/,
  );
  assert.throws(
    () =>
      buildQualifiedJobCatalog({
        repoRoot: ".",
        identity: { ...identity, event: "merge_group" },
        retirementFull: false,
        releaseQualification: false,
        compareRustTestProfile: false,
      }),
    /ordinary merge-group subset/,
  );
});

test("a scheduled source run cannot impersonate an explicit full deletion audit", () => {
  assert.throws(
    () =>
      buildQualifiedJobCatalog({
        repoRoot: ".",
        identity: { event: "schedule" } as QualifiedSourceIdentity,
        retirementFull: false,
        releaseQualification: false,
        compareRustTestProfile: false,
        deletionAudit: true,
      }),
    /explicit full dispatch/,
  );
});

test("owning workflow dirt and stale physical source cannot receive a catalog", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "vize-qualified-dirty-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });
  try {
    git("init", "--quiet");
    git("config", "user.name", "Source catalog test");
    git("config", "user.email", "test@example.invalid");
    mkdirSync(path.join(cwd, ".github/workflows"), { recursive: true });
    const file = path.join(cwd, ".github/workflows/check.yml");
    writeFileSync(file, "jobs: {}\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "fixture");
    const exact = identity(cwd, "schedule");
    const options = {
      repoRoot: cwd,
      identity: exact,
      retirementFull: false,
      releaseQualification: false,
      compareRustTestProfile: false,
    };
    assert.throws(
      () =>
        buildQualifiedJobCatalog({
          ...options,
          identity: { ...exact, sourceTree: "a".repeat(40) },
        }),
      /physical source tree/,
    );
    assert.throws(
      () =>
        buildQualifiedJobCatalog({
          ...options,
          identity: { ...exact, sourceRevision: "b".repeat(40), workflowSha: "b".repeat(40) },
        }),
      /physical source HEAD/,
    );
    writeFileSync(file, "jobs: { silently: changed }\n");
    assert.throws(() => buildQualifiedJobCatalog(options), /dirty owning source workflow/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("committed production graph retains exhaustive schedule cells and skipped source wrappers", () => {
  const exact = identity(repoRoot, "schedule");
  exact.workflowRef =
    "ubugeeei-prod/vize/.github/workflows/check.yml@refs/heads/source@qualification";
  const catalog = buildQualifiedJobCatalog({
    repoRoot,
    identity: exact,
    retirementFull: false,
    releaseQualification: false,
    compareRustTestProfile: false,
  });
  for (const leaf of ["full-rust-workspace", "branch-coverage", "playground-test"])
    assert.ok(
      catalog.requiredJobs.some((job) => job.callPath.join("/") === `full-qualification/${leaf}`),
    );
  for (const wrapper of ["pr-source-checks", "semver-checks"])
    assert.ok(catalog.skippedJobs.some((job) => job.callPath.join("/") === wrapper));
  assert.deepEqual(
    catalog.afterBoundarySkippedJobs.map((job) => job.name),
    ["legacy-deletion-guard", "level-deletion-audit", "test-report"],
  );
  assert.ok(
    catalog.afterBoundarySkippedJobs.every(
      (job) =>
        job.condition.value === false &&
        job.condition.context.event === exact.event &&
        job.condition.context.workflowRef === exact.workflowRef,
    ),
  );
  assert.ok(
    catalog.referencedWorkflows.some((ref) => ref.path.includes("/pr-rust-differential.yml@")),
  );
  assert.equal(catalog.afterBoundaryWorkflows.length, 1);
  assert.ok(catalog.afterBoundaryWorkflows[0].path.includes("/level-deletion-readiness.yml@"));
  assert.deepEqual(
    catalog.afterBoundaryJobs.map((job) => job.name),
    ["qualified-source-final"],
  );
  assert.match(catalog.closureSha256, /^[0-9a-f]{64}$/);
  assert.ok(
    catalog.referencedWorkflows.every(
      (reference) => reference.ref === "refs/heads/source@qualification",
    ),
  );
});

test("committed release dispatch preserves SemVer cells and explicit source coverage exception", () => {
  const exact = identity(repoRoot, "workflow_dispatch");
  exact.workflowRef = "ubugeeei-prod/vize/.github/workflows/check.yml@refs/tags/v1.0.0";
  const catalog = buildQualifiedJobCatalog({
    repoRoot,
    identity: exact,
    retirementFull: false,
    releaseQualification: true,
    compareRustTestProfile: true,
  });
  assert.equal(
    catalog.requiredJobs.filter((job) => job.callPath[0] === "semver-checks").length,
    12,
  );
  assert.ok(catalog.skippedJobs.some((job) => job.callPath[0] === "source-coverage"));
  assert.deepEqual(
    catalog.afterBoundaryJobs.map((job) => job.name),
    ["qualified-source-final"],
  );
});

test("committed explicit full dispatch adds the actual audit leaf while PR consumers remain skipped", () => {
  const catalog = buildQualifiedJobCatalog({
    repoRoot,
    identity: identity(repoRoot, "workflow_dispatch"),
    retirementFull: false,
    releaseQualification: false,
    compareRustTestProfile: false,
    deletionAudit: true,
  });
  assert.deepEqual(
    catalog.afterBoundaryJobs.map((job) => job.name),
    ["level-deletion-audit / deletion-readiness", "qualified-source-final"],
  );
  for (const id of ["legacy-deletion-guard", "test-report"])
    assert.ok(catalog.afterBoundarySkippedJobs.some((job) => job.callPath.join("/") === id));
  assert.ok(!catalog.skippedJobs.some((job) => job.callPath.join("/") === "level-deletion-audit"));
});

test("committed retirement graph keeps both reusable call paths and authenticated consumer order", () => {
  const exact = identity(repoRoot, "merge_group");
  // Explicit local models exercise the real planners without starting Rust or reading network state.
  const packages = [...new Set(RUST_TEST_COHORTS.flatMap((cohort) => cohort.packages))];
  const cargoMetadata = {
    workspace_root: repoRoot,
    workspace_members: packages,
    packages: packages.map((name) => ({
      id: name,
      name,
      manifest_path: path.join(repoRoot, "model", name, "Cargo.toml"),
      dependencies: [],
    })),
  };
  const paths = [...new Set(testedPackageGroups.flatMap((group) => group.packages))];
  const workspace = paths.map((file, index) => ({
    name: `@model/package-${index}`,
    path: file.slice(2),
    dependencies: [],
  }));
  const catalog = buildQualifiedJobCatalog({
    repoRoot,
    identity: exact,
    retirementFull: true,
    releaseQualification: false,
    compareRustTestProfile: false,
    baseRevision: exact.sourceRevision,
    cargoMetadata,
    workspace,
  });
  for (const prefix of ["pr-source-checks", "full-qualification"]) {
    assert.equal(
      catalog.requiredJobs.filter(
        (job) =>
          job.callPath.join("/") ===
          `${prefix}/nuxt-module-qualification/nuxt2-bridge/nuxt2-bridge-module-build`,
      ).length,
      2,
    );
    assert.ok(
      catalog.requiredJobs.some(
        (job) =>
          job.callPath.join("/") ===
          (prefix === "pr-source-checks"
            ? "pr-source-checks/affected-tooling-cli/cli"
            : "full-qualification/full-source-cli/cli"),
      ),
    );
  }
  assert.equal(
    catalog.requiredJobs.filter(
      (job) =>
        job.callPath.join("/") ===
        "full-qualification/nuxt-module-qualification/nuxt4-styles/nuxt-style-build",
    ).length,
    3,
  );
  assert.ok(
    catalog.skippedJobs.some(
      (job) =>
        job.callPath.join("/") ===
        "pr-source-checks/nuxt-module-qualification/nuxt4-styles/nuxt-style-build",
    ),
  );
  assert.deepEqual(
    catalog.afterBoundaryJobs.map((job) => job.name),
    [
      "legacy-deletion-guard",
      "level-deletion-audit / deletion-readiness",
      "qualified-source-final",
      "test-report",
    ],
  );
  assert.deepEqual(catalog.afterBoundarySkippedJobs, []);
  assert.ok(
    !catalog.referencedWorkflows.some((ref) => ref.path.includes("/level-deletion-readiness.yml@")),
  );
});
