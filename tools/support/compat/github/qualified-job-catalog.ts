import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { relative, resolve, sep } from "node:path";
import type {
  QualifiedJobPlan,
  QualifiedInapplicableConsumerPlan,
  QualifiedWorkflowReference,
} from "../../../../tests/differential/qualified-source-schema.ts";
import {
  trustedJobPlans,
  staticMatrix,
  type CatalogOptions,
  type MatrixCell,
} from "./qualified-job-plans.ts";
import {
  approvedInputs,
  assertJobContracts,
  jobSelected,
  workflowInputs,
  type JobPolicyContext,
} from "./qualified-job-policy.ts";
import {
  qualifiedWorkflowFromUnknown,
  type QualifiedWorkflow as Workflow,
  type QualifiedWorkflowJob as Job,
} from "./qualified-workflow-source.ts";

export type QualifiedJobCatalog = {
  requiredJobs: QualifiedJobPlan[];
  skippedJobs: QualifiedJobPlan[];
  afterBoundaryJobs: QualifiedJobPlan[];
  afterBoundarySkippedJobs: QualifiedInapplicableConsumerPlan[];
  referencedWorkflows: QualifiedWorkflowReference[];
  afterBoundaryWorkflows: QualifiedWorkflowReference[];
  closureSha256: string;
};

const require = createRequire(import.meta.url);
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const rootWorkflow = ".github/workflows/check.yml";
const producer = "qualified-source";
const postBoundary = new Set([
  "level-deletion-audit",
  "legacy-deletion-guard",
  "test-report",
  "qualified-source-final",
]);
const jobNeeds = (job: Job): string[] =>
  typeof job.needs === "string" ? [job.needs] : (job.needs ?? []);

function displayName(id: string, job: Job, cell: MatrixCell, skipped = false): string {
  const name = job.name ?? id;
  if (skipped) return name;
  const rendered = name.replace(/\$\{\{ matrix\.([\w-]+) \}\}/g, (_, axis: string) => {
    assert.ok(Object.hasOwn(cell, axis), `missing job-name matrix axis: ${axis}`);
    const value = cell[axis];
    assert.ok(
      typeof value === "string" || typeof value === "number" || typeof value === "boolean",
      "scalar job-name axis required",
    );
    return String(value);
  });
  assert.ok(!rendered.includes("${{"), `unreviewed source job-name expression: ${name}`);
  assert.ok(rendered.length > 0 && !/[\r\n]/.test(rendered), "plain source job name required");
  if (job.name === undefined && Object.keys(cell).length) {
    const values = Object.values(cell).map((value) => {
      assert.ok(
        typeof value === "string" || typeof value === "number" || typeof value === "boolean",
        "unnamed source job requires scalar matrix values",
      );
      return String(value);
    });
    return `${rendered} (${values.join(", ")})`;
  }
  return rendered;
}

/** Pre-run catalog from the production source graph, without accepting API job names as input. */
export function buildQualifiedJobCatalog(options: CatalogOptions): QualifiedJobCatalog {
  const { identity } = options;
  assert.ok(
    ["merge_group", "schedule", "workflow_dispatch"].includes(identity.event),
    "ordinary PR subsets cannot qualify source",
  );
  assert.equal(typeof options.retirementFull, "boolean");
  assert.equal(typeof options.releaseQualification, "boolean");
  assert.equal(typeof options.compareRustTestProfile, "boolean");
  const deletionAudit = options.deletionAudit ?? false;
  assert.equal(typeof deletionAudit, "boolean");
  assert.ok(
    !deletionAudit || identity.event === "workflow_dispatch",
    "deletion audit requires an explicit full dispatch",
  );
  assert.ok(
    identity.event !== "merge_group" || options.retirementFull,
    "ordinary merge-group subset cannot qualify source",
  );
  assert.ok(
    !options.retirementFull || identity.event === "merge_group",
    "retirement full requires a merge group",
  );
  assert.equal(identity.workflowPath, rootWorkflow);
  assert.match(identity.sourceRevision, /^[0-9a-f]{40}$/);
  assert.match(identity.sourceTree, /^[0-9a-f]{40}$/);
  assert.equal(identity.workflowSha, identity.sourceRevision, "foreign source driver refused");
  const workflowPrefix = `${identity.repository}/${rootWorkflow}@`;
  assert.ok(identity.workflowRef.startsWith(workflowPrefix));
  const ref = identity.workflowRef.slice(workflowPrefix.length);
  assert.ok(
    ref?.startsWith("refs/heads/") || ref?.startsWith("refs/tags/"),
    "exact workflow source ref required",
  );
  const repoRoot = realpathSync(options.repoRoot);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  assert.equal(
    git("rev-parse", "HEAD").trim(),
    identity.sourceRevision,
    "physical source HEAD required",
  );
  assert.equal(
    git("rev-parse", "HEAD^{tree}").trim(),
    identity.sourceTree,
    "physical source tree required",
  );
  const files = new Map<string, { text: string; workflow: Workflow }>();
  const mandatoryRefs = new Set<string>();
  const optionalRefs = new Set<string>();
  function read(file: string): Workflow {
    if (files.has(file)) return files.get(file)!.workflow;
    assert.match(file, /^\.github\/workflows\/[\w.-]+\.yml$/);
    const absolute = realpathSync(resolve(repoRoot, file));
    assert.ok(
      !relative(repoRoot, absolute).split(sep).includes(".."),
      "workflow source escaped repository",
    );
    const text = readFileSync(absolute, "utf8");
    assert.ok(
      text === git("show", `${identity.sourceRevision}:${file}`),
      `dirty owning source workflow: ${file}`,
    );
    const yaml = require("yaml") as { parse(value: string): unknown };
    const workflow = qualifiedWorkflowFromUnknown(yaml.parse(text));
    assertJobContracts(file, workflow.jobs);
    files.set(file, { text, workflow });
    return workflow;
  }
  function staticClosure(file: string, optional = false, stack: string[] = []) {
    assert.ok(!stack.includes(file), "recursive source workflow call");
    const workflow = read(file);
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (!job.uses) continue;
      assert.ok(job.uses.startsWith("./.github/workflows/"), "foreign reusable source refused");
      const child = job.uses.slice(2);
      const consumer = optional || (file === rootWorkflow && id === "level-deletion-audit");
      (consumer ? optionalRefs : mandatoryRefs).add(child);
      staticClosure(child, consumer, [...stack, file]);
    }
  }
  staticClosure(rootWorkflow);
  const root = read(rootWorkflow);
  assert.equal(
    root.jobs["iteration-plan"].outputs?.["audit-required"],
    "${{ steps.scope.outputs.audit-required }}",
    "audit selection must come from the completed pre-run scope planner",
  );
  const auditMode = read(".github/workflows/level-deletion-readiness.yml").on?.workflow_call
    ?.inputs?.["audit-mode"];
  assert.ok(auditMode, "typed audit mode required");
  assert.equal(auditMode.type, "string");
  assert.equal(auditMode.required, true);
  const auditInput = root.on?.workflow_dispatch?.inputs?.["deletion-audit"];
  assert.ok(auditInput, "explicit deletion audit input required");
  assert.equal(auditInput.type, "boolean", "typed explicit deletion audit input required");
  assert.equal(auditInput.default, false, "deletion audit must be an explicit opt-in");
  assert.notEqual(auditInput.required, true, "ordinary dispatch defaults must remain unchanged");
  const plans = trustedJobPlans(options);
  const requiredJobs: QualifiedJobPlan[] = [];
  const skippedJobs: QualifiedJobPlan[] = [];
  const afterBoundaryJobs: QualifiedJobPlan[] = [];
  const afterBoundarySkippedJobs: QualifiedInapplicableConsumerPlan[] = [];
  const baseContext: JobPolicyContext = {
    event: identity.event,
    retirementFull: options.retirementFull,
    deletionAudit,
    releaseQualification: options.releaseQualification,
    releaseRef: /^refs\/(?:heads\/release\/v|tags\/v)/.test(ref),
    inputs: {},
    tooling: plans.tooling,
    canonical: plans.canonical,
    nuxt: true,
  };
  const selectedRoot = new Set<string>();
  function expand(
    file: string,
    path: string[],
    prefix: string[],
    inherited: Record<string, unknown>,
    after = false,
  ) {
    const workflow = read(file);
    const inputs = workflowInputs(workflow.on?.workflow_call?.inputs ?? {}, inherited, after);
    const context = {
      ...baseContext,
      inputs,
      nuxt: plans.nuxt(inputs["retirement-full"] === true),
    };
    for (const [id, job] of Object.entries(workflow.jobs)) {
      const callPath = [...path, id];
      const enabled = jobSelected(job.if, context);
      if (file === rootWorkflow && enabled) selectedRoot.add(id);
      if (file === rootWorkflow && id === producer) {
        assert.ok(enabled, "source producer must apply to full source policy");
        assert.equal(displayName(id, job, {}), producer, "fixed source producer name required");
        continue;
      }
      const consumer = after || (file === rootWorkflow && postBoundary.has(id));
      if (!enabled) {
        assert.ok(
          !(path[0] === "full-qualification" && file.endsWith("/full-qualification.yml")),
          `incomplete full qualification propagation: ${id}`,
        );
        assert.ok(
          !(
            path[0] === "full-qualification" &&
            file.endsWith("/08-nuxt-styles.yml") &&
            id === "nuxt-style-build"
          ),
          "incomplete full Nuxt propagation",
        );
        const skipped = {
          callPath,
          matrix: {},
          name: [...prefix, displayName(id, job, {}, true)].join(" / "),
        };
        if (consumer) {
          assert.equal(file, rootWorkflow, "only fixed root consumers can be inapplicable");
          assert.ok(postBoundary.has(id) && id !== "qualified-source-final");
          assert.ok(job.if, "inapplicable consumer requires its source condition");
          afterBoundarySkippedJobs.push({
            ...skipped,
            condition: {
              workflowPath: file,
              expression: job.if,
              value: false,
              context: {
                event: identity.event,
                workflowRef: identity.workflowRef,
                retirementFull: context.retirementFull,
                deletionAudit: context.deletionAudit,
                releaseQualification: context.releaseQualification,
                releaseRef: context.releaseRef,
                tooling: context.tooling,
                canonical: context.canonical,
                nuxt: context.nuxt,
                inputs: {
                  "release-qualification": options.releaseQualification,
                  "compare-rust-test-profile": options.compareRustTestProfile,
                  "deletion-audit": deletionAudit,
                },
              },
            },
          });
        } else skippedJobs.push(skipped);
        continue;
      }
      const cells =
        plans.dynamic(file, id, job.strategy?.matrix, inputs) ?? staticMatrix(job.strategy?.matrix);
      for (const matrix of cells) {
        const name = [...prefix, displayName(id, job, matrix)].join(" / ");
        if (job.uses) {
          // Receipt/run inputs are opaque to the fixed post-boundary audit leaf.
          // They must never become pre-run source selection authority.
          const childInputs = consumer
            ? {}
            : approvedInputs(
                job.with ?? {},
                inputs,
                plans.outputs,
                context,
                identity.sourceRevision,
              );
          expand(
            job.uses.slice(2),
            callPath,
            [...prefix, displayName(id, job, matrix)],
            childInputs,
            consumer,
          );
        } else (consumer ? afterBoundaryJobs : requiredJobs).push({ callPath, matrix, name });
      }
    }
  }
  expand(rootWorkflow, [], [], {
    "release-qualification": options.releaseQualification,
    "compare-rust-test-profile": options.compareRustTestProfile,
    "deletion-audit": deletionAudit,
  });
  for (const id of [
    "iteration-plan",
    "instruction-counts",
    "level-dependency-direction",
    "nix-flake",
    "fmt-rust",
    "check-js",
    "security-audit",
    "node-engine-compat",
    "check-vize-apps",
    "vue-parity",
    "full-qualification",
    "full-js-report",
    "coverage",
  ])
    assert.ok(selectedRoot.has(id), `missing full source root: ${id}`);
  if (
    !(
      identity.event === "workflow_dispatch" &&
      options.releaseQualification &&
      baseContext.releaseRef
    )
  )
    assert.ok(selectedRoot.has("source-coverage"));
  function rootAncestors(start: string): Set<string> {
    const ancestors = new Set<string>();
    function dependencies(id: string, stack: string[] = []) {
      assert.ok(!stack.includes(id), "cyclic source dependency graph");
      assert.ok(root.jobs[id], `unknown source dependency: ${id}`);
      for (const need of jobNeeds(root.jobs[id])) {
        ancestors.add(need);
        dependencies(need, [...stack, id]);
      }
    }
    dependencies(start);
    return ancestors;
  }
  const ancestors = rootAncestors(producer);
  for (const id of selectedRoot)
    if (id !== producer && !postBoundary.has(id)) {
      assert.ok(ancestors.has(id), `producer does not depend on source suite: ${id}`);
      if (id !== "iteration-plan")
        assert.ok(
          rootAncestors(id).has("iteration-plan"),
          `source suite starts before complete planning: ${id}`,
        );
    }
  for (const id of ancestors)
    assert.ok(!postBoundary.has(id), "source producer depends on a post-boundary consumer");
  if (options.retirementFull || deletionAudit) {
    assert.ok(selectedRoot.has("level-deletion-audit"), "missing selected deletion audit");
    assert.ok(
      rootAncestors("level-deletion-audit").has(producer),
      "audit must depend on qualified source",
    );
  }
  if (options.retirementFull) {
    assert.equal(afterBoundarySkippedJobs.length, 0, "retirement consumers cannot be disabled");
    for (const id of postBoundary)
      assert.ok(selectedRoot.has(id), `missing post-boundary consumer: ${id}`);
    assert.ok(
      rootAncestors("legacy-deletion-guard").has("level-deletion-audit"),
      "guard must follow authenticated audit",
    );
    assert.ok(
      rootAncestors("test-report").has("legacy-deletion-guard"),
      "final report must follow legacy guard",
    );
  }
  for (const id of [producer, "level-deletion-audit", "legacy-deletion-guard", "test-report"])
    assert.ok(
      rootAncestors("qualified-source-final").has(id),
      `source finalizer must follow ${id}`,
    );
  assert.ok(selectedRoot.has("qualified-source-final"), "full source finalizer must apply");
  const all = [...requiredJobs, ...skippedJobs, ...afterBoundaryJobs, ...afterBoundarySkippedJobs];
  assert.equal(
    new Set(all.map((job) => job.name)).size,
    all.length,
    "ambiguous qualified source job names",
  );
  assert.ok(!all.some((job) => job.name === producer));
  assert.equal(
    new Set(all.map((job) => JSON.stringify([job.callPath, job.matrix]))).size,
    all.length,
    "duplicate source execution cell",
  );
  const reference = (file: string): QualifiedWorkflowReference => ({
    path: `${identity.repository}/${file}@${identity.sourceRevision}`,
    sha: identity.sourceRevision,
    ref,
  });
  const sort = <T extends QualifiedJobPlan>(jobs: T[]) =>
    jobs.sort((left, right) => left.name.localeCompare(right.name));
  return {
    requiredJobs: sort(requiredJobs),
    skippedJobs: sort(skippedJobs),
    afterBoundaryJobs: sort(afterBoundaryJobs),
    afterBoundarySkippedJobs: sort(afterBoundarySkippedJobs),
    referencedWorkflows: [...mandatoryRefs].sort().map(reference),
    afterBoundaryWorkflows: [...optionalRefs]
      .filter((file) => !mandatoryRefs.has(file))
      .sort()
      .map(reference),
    closureSha256: hash(
      JSON.stringify(
        [...files]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([file, value]) => [file, hash(value.text)]),
      ),
    ),
  };
}
