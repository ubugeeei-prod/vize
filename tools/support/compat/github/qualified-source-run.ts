// Pre-run plans and unqualified receipts are separate from completed API authority.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  qualifiedIdentityFromUnknown,
  qualifiedPlanDigest,
  qualifiedPlanFromUnknown,
  type QualifiedSourceExpectation,
  type QualifiedSourceIdentity,
} from "../../../../tests/differential/qualified-source-schema.ts";
import { buildT1SourceCatalog } from "../../../../tests/differential/deletion-source-catalog.ts";
import {
  createQualifiedSourceReceipt,
  verifyQualifiedSourceFinalizer,
} from "../../../../tests/differential/qualified-source.ts";
import { fetchQualifiedSourceApi } from "../../../../tests/differential/qualified-source-api.ts";
import { planLegacyRetirement } from "../davinci/retirement-plan.ts";

const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const required = (name: string): string => {
  const value = process.env[name];
  assert(value, `Missing authenticated ${name}`);
  return value;
};
const integer = (name: string): number => {
  const value = required(name);
  assert(/^[1-9][0-9]*$/.test(value), `Invalid ${name}`);
  const result = Number(value);
  assert(Number.isSafeInteger(result), `Invalid ${name}`);
  return result;
};
const boolean = (name: string): boolean => {
  const value = required(name);
  assert(value === "true" || value === "false", `Invalid ${name}`);
  return value === "true";
};

export function qualifiedIdentityFromEnvironment(): QualifiedSourceIdentity {
  const sourceRevision = required("GITHUB_SHA");
  assert.equal(git("rev-parse", "HEAD"), sourceRevision, "physical source differs");
  assert.equal(
    git("status", "--porcelain", "--untracked-files=no"),
    "",
    "qualification source has tracked edits",
  );
  const identity = qualifiedIdentityFromUnknown({
    repository: required("GITHUB_REPOSITORY"),
    sourceRevision,
    sourceTree: git("rev-parse", "HEAD^{tree}"),
    workflowPath: ".github/workflows/check.yml",
    workflowRef: required("GITHUB_WORKFLOW_REF"),
    workflowSha: required("GITHUB_WORKFLOW_SHA"),
    event: required("GITHUB_EVENT_NAME"),
    runId: integer("GITHUB_RUN_ID"),
    runAttempt: integer("GITHUB_RUN_ATTEMPT"),
  });
  assert.equal(identity.workflowSha, sourceRevision, "foreign qualification workflow refused");
  return identity;
}

function output(values: Readonly<Record<string, string | number>>): void {
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(""),
    );
}

function write(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

export async function createPreRunPlan(out: string): Promise<void> {
  const { buildQualifiedJobCatalog } = await import("./qualified-job-catalog.ts");
  const identity = qualifiedIdentityFromEnvironment();
  const retirement = planLegacyRetirement({
    event: identity.event,
    githubSha: identity.sourceRevision,
    baseSha: process.env.EVENT_BASE_SHA,
    mergeGroupHeadSha: process.env.MERGE_GROUP_HEAD_SHA,
  });
  assert(
    identity.event !== "merge_group" || retirement.retirementFull,
    "ordinary merge-group subsets cannot emit full source plans",
  );
  const labels: unknown = JSON.parse(process.env.PR_LABELS ?? "[]");
  assert(Array.isArray(labels) && labels.every((value) => typeof value === "string"));
  const deletionAudit = boolean("DELETION_AUDIT");
  const jobs = buildQualifiedJobCatalog({
    repoRoot: process.cwd(),
    identity,
    retirementFull: retirement.retirementFull,
    deletionAudit,
    releaseQualification: boolean("RELEASE_QUALIFICATION"),
    compareRustTestProfile: boolean("COMPARE_RUST_TEST_PROFILE"),
    labels,
    baseRevision: retirement.baseRevision ?? undefined,
  });
  const catalog = await buildT1SourceCatalog({
    repoRoot: process.cwd(),
    sourceRevision: identity.sourceRevision,
    runId: identity.runId,
    runAttempt: identity.runAttempt,
  });
  const plan = qualifiedPlanFromUnknown({
    schema: "vize.qualified-source-plan",
    version: 1,
    identity,
    producerJobName: "qualified-source",
    ...jobs,
    scope: catalog.scope,
  });
  write(out, plan);
  write(out + ".writers.json", catalog.writers);
  output({
    "audit-required": String(retirement.retirementFull || deletionAudit),
    "qualified-plan-sha256": qualifiedPlanDigest(plan),
    "qualified-closure-sha256": plan.closureSha256,
  });
}

export function qualifiedExpectationFromEnvironment(): QualifiedSourceExpectation {
  return {
    ...qualifiedIdentityFromEnvironment(),
    planSha256: required("EXPECTED_PLAN_SHA256"),
    closureSha256: required("EXPECTED_CLOSURE_SHA256"),
  };
}

export function createUnqualifiedReceipt(planFile: string, out: string): void {
  const expectation = qualifiedExpectationFromEnvironment();
  const plan: unknown = JSON.parse(readFileSync(planFile, "utf8"));
  assert.equal(qualifiedPlanDigest(plan), expectation.planSha256, "pre-run plan digest differs");
  const api = fetchQualifiedSourceApi(expectation);
  const receipt = createQualifiedSourceReceipt({ plan, expectation, ...api });
  write(out, receipt);
  output({ "producer-job-id": receipt.producerJobId });
}

export function finalizeQualifiedSource(root: string): void {
  const expectation = qualifiedExpectationFromEnvironment();
  const plan: unknown = JSON.parse(
    readFileSync(resolve(root, "qualified-source-plan.json"), "utf8"),
  );
  const receipt: unknown = JSON.parse(
    readFileSync(resolve(root, "qualified-source-receipt.json"), "utf8"),
  );
  const api = fetchQualifiedSourceApi(expectation);
  const assessment = verifyQualifiedSourceFinalizer(
    { plan, receipt, expectation, ...api },
    "qualified-source-final",
  );
  assert(assessment.ready, assessment.blockers.join("\n"));
  process.stdout.write(
    `Verified terminal source consumers for ${expectation.sourceRevision} run ${expectation.runId}/${expectation.runAttempt}.\n`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, file, out, ...extra] = process.argv.slice(2);
  assert(extra.length === 0, "unexpected qualification arguments");
  if (mode === "plan" && file && out === undefined) await createPreRunPlan(resolve(file));
  else if (mode === "produce" && file === undefined && out === undefined) {
    const root = resolve(required("RUNNER_TEMP"), "qualified-source");
    createUnqualifiedReceipt(
      resolve(root, "qualified-source-plan.json"),
      resolve(root, "qualified-source-receipt.json"),
    );
  } else if (mode === "finalize" && file === undefined && out === undefined)
    finalizeQualifiedSource(resolve(required("RUNNER_TEMP"), "qualified-source"));
  else if (mode === "produce" && file && out) createUnqualifiedReceipt(resolve(file), resolve(out));
  else throw new Error("Expected plan OUT, produce PLAN OUT, or finalize");
}
