import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const legacyManifest =
  /^crates\/(?:vize_armature|vize_relief|vize_croquis(?:_cf)?|vize_atelier_[^/]+)\/Cargo\.toml$/;
const auditWorkflow = ".github/workflows/level-deletion-readiness.yml";
const shaPattern = /^[0-9a-f]{40}$/;

interface LegacyRouteWitness {
  readonly route: string;
  readonly path: string;
  readonly marker: string;
}

const legacyRouteWitnesses: readonly LegacyRouteWitness[] = [
  {
    route: "CLI build compatibility compiler",
    path: "crates/vize/src/commands/build/runner/compile.rs",
    marker: "compile_sfc_with_custom_elements_template_syntax_codegen_and_experimental_options(",
  },
  {
    route: "CLI build stats compatibility compiler",
    path: "crates/vize/src/commands/build/runner/compile_stats.rs",
    marker: "compile_sfc_with_custom_elements_template_syntax_codegen_and_experimental_options(",
  },
  {
    route: "DOM compatibility emitter",
    path: "crates/vize_atelier_dom/src/compile/inner.rs",
    marker: "generate_with_sections_and_experimental_options_slot_scope_and_environment(",
  },
  {
    route: "DOM SFC compatibility selection",
    path: "crates/vize_atelier_dom/src/compile/sfc.rs",
    marker: "DomCompilePipelineOptions::after_refusal_with_experimental_options(",
  },
  {
    route: "SSR compatibility emitter",
    path: "crates/vize_atelier_ssr/src/compile.rs",
    marker: "codegen_ctx.generate(&root)",
  },
  {
    route: "Vapor compatibility transform",
    path: "crates/vize_atelier_vapor/src/compile/inner.rs",
    marker: "transform_with_custom_elements_and_template_syntax_quirks_and_hoisted_scope_id(",
  },
  {
    route: "Vapor compatibility emitter",
    path: "crates/vize_atelier_vapor/src/compile/inner.rs",
    marker: "vapor_lower::transform_to_ir_with_spans(",
  },
];

/** The planner and guard inspect the same closed set of compatibility routes. */
export function legacyRouteWitnessPaths(): string[] {
  return [...new Set(legacyRouteWitnesses.map(({ path }) => path))];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function removedLegacyManifests(nameStatus: string): string[] {
  const removed: string[] = [];
  for (const line of nameStatus.trim().split("\n")) {
    if (!line) continue;
    const [status = "", source = ""] = line.split("\t");
    if ((status === "D" || status.startsWith("R")) && legacyManifest.test(source)) {
      removed.push(source);
    }
  }
  return removed;
}

export function retiredLegacyRouteWitnesses(
  baseFiles: Readonly<Record<string, string | undefined>>,
  candidateFiles: Readonly<Record<string, string | undefined>>,
): string[] {
  return legacyRouteWitnesses
    .filter(({ path, marker }) => baseFiles[path]?.includes(marker) === true)
    .filter(({ path, marker }) => candidateFiles[path]?.includes(marker) !== true)
    .map(({ route, path }) => `${route} (${path})`);
}

export function missingLegacyRouteWitnesses(
  files: Readonly<Record<string, string | undefined>>,
): string[] {
  return legacyRouteWitnesses
    .filter(({ path, marker }) => files[path]?.includes(marker) !== true)
    .map(({ route, path }) => `${route} (${path})`);
}

export function hasExactSuccessfulAudit(response: unknown, sha: string): boolean {
  return (
    isRecord(response) &&
    Number.isSafeInteger(response.total_count) &&
    Number(response.total_count) >= 0 &&
    Array.isArray(response.workflow_runs) &&
    response.workflow_runs.length <= Number(response.total_count) &&
    response.workflow_runs.some(
      (run: unknown) =>
        isRecord(run) &&
        run.head_sha === sha &&
        run.path === auditWorkflow &&
        run.event === "workflow_dispatch" &&
        run.status === "completed" &&
        run.conclusion === "success",
    )
  );
}

export interface CallableAuditIdentity {
  readonly repository: string;
  readonly sourceRevision: string;
  readonly sourceTree: string;
  readonly runId: number;
  readonly runAttempt: number;
  readonly jobId: number;
  readonly planSha256: string;
}

/** A successful leaf authorizes its exact candidate while Check is still running. */
export function hasExactSuccessfulCallableAudit(
  run: unknown,
  job: unknown,
  expected: CallableAuditIdentity,
): boolean {
  return (
    /^[a-f0-9]{64}$/.test(expected.planSha256) &&
    auditJobMatches(run, job, expected, "queue-candidate")
  );
}

export type IndependentAuditIdentity = Omit<CallableAuditIdentity, "planSha256">;

export function hasExactSuccessfulIndependentAudit(
  run: unknown,
  job: unknown,
  expected: IndependentAuditIdentity,
): boolean {
  return auditJobMatches(run, job, expected, "independent-source");
}

function auditJobMatches(
  run: unknown,
  job: unknown,
  expected: IndependentAuditIdentity,
  mode: "queue-candidate" | "independent-source",
): boolean {
  if (
    !isRecord(run) ||
    !isRecord(job) ||
    !isRecord(run.repository) ||
    !isRecord(run.head_repository) ||
    !isRecord(run.head_commit)
  )
    return false;
  const parentIsLive =
    ["queued", "in_progress"].includes(String(run.status)) && run.conclusion === null;
  const parentSucceeded = run.status === "completed" && run.conclusion === "success";
  return (
    shaPattern.test(expected.sourceRevision) &&
    shaPattern.test(expected.sourceTree) &&
    [expected.runId, expected.runAttempt, expected.jobId].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    ) &&
    run.id === expected.runId &&
    run.run_attempt === expected.runAttempt &&
    run.repository.full_name === expected.repository &&
    run.head_repository.full_name === expected.repository &&
    run.head_sha === expected.sourceRevision &&
    run.head_commit.id === expected.sourceRevision &&
    run.head_commit.tree_id === expected.sourceTree &&
    run.path === ".github/workflows/check.yml" &&
    run.event === (mode === "queue-candidate" ? "merge_group" : "workflow_dispatch") &&
    (mode === "queue-candidate" ? parentIsLive || parentSucceeded : parentSucceeded) &&
    job.id === expected.jobId &&
    job.run_id === expected.runId &&
    job.run_attempt === expected.runAttempt &&
    job.head_sha === expected.sourceRevision &&
    job.name === "level-deletion-audit / deletion-readiness" &&
    job.status === "completed" &&
    job.conclusion === "success"
  );
}

function command(binary: string, args: readonly string[]): string {
  return execFileSync(binary, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function ensureCommit(sha: string): void {
  try {
    command("git", ["cat-file", "-e", `${sha}^{commit}`]);
  } catch {
    command("git", ["fetch", "--no-tags", "--depth=1", "origin", sha]);
  }
}

function successfulAuditAt(repository: string, sha: string): boolean {
  const query =
    `repos/${repository}/actions/workflows/level-deletion-readiness.yml/runs` +
    `?event=workflow_dispatch&head_sha=${sha}&status=success&per_page=100`;
  const response: unknown = JSON.parse(command("gh", ["api", query]));
  if (!hasExactSuccessfulAudit(response, sha)) return false;
  if (!isRecord(response) || !Array.isArray(response.workflow_runs)) return false;
  const tree = command("git", ["rev-parse", `${sha}^{tree}`]).trim();
  for (const listed of response.workflow_runs) {
    if (!hasExactSuccessfulAudit({ total_count: 1, workflow_runs: [listed] }, sha)) continue;
    if (
      !isRecord(listed) ||
      typeof listed.id !== "number" ||
      !Number.isSafeInteger(listed.id) ||
      Number(listed.id) <= 0 ||
      !Number.isSafeInteger(listed.run_attempt) ||
      Number(listed.run_attempt) <= 0
    )
      throw new Error("Standalone audit identity is malformed");
    const current: unknown = JSON.parse(
      command("gh", ["api", `repos/${repository}/actions/runs/${listed.id}`]),
    );
    if (
      isRecord(current) &&
      current.id === listed.id &&
      current.run_attempt === listed.run_attempt &&
      isRecord(current.repository) &&
      current.repository.full_name === repository &&
      isRecord(current.head_repository) &&
      current.head_repository.full_name === repository &&
      isRecord(current.head_commit) &&
      current.head_commit.id === sha &&
      current.head_commit.tree_id === tree &&
      hasExactSuccessfulAudit({ total_count: 1, workflow_runs: [current] }, sha)
    )
      return true;
  }
  return false;
}

function successfulIndependentAuditAt(repository: string, sha: string): boolean {
  if (successfulAuditAt(repository, sha)) return true;
  const route =
    `repos/${repository}/actions/workflows/check.yml/runs` +
    `?event=workflow_dispatch&head_sha=${sha}&status=success&per_page=100`;
  const response: unknown = JSON.parse(command("gh", ["api", route]));
  if (
    !isRecord(response) ||
    !Array.isArray(response.workflow_runs) ||
    !Number.isSafeInteger(response.total_count) ||
    Number(response.total_count) < response.workflow_runs.length
  )
    throw new Error("Independent audit run inventory is malformed");
  const sourceTree = command("git", ["rev-parse", `${sha}^{tree}`]).trim();
  for (const value of response.workflow_runs) {
    if (
      !isRecord(value) ||
      typeof value.id !== "number" ||
      !Number.isSafeInteger(value.id) ||
      Number(value.id) <= 0 ||
      typeof value.run_attempt !== "number" ||
      !Number.isSafeInteger(value.run_attempt) ||
      Number(value.run_attempt) <= 0
    )
      throw new Error("Independent audit run identity is malformed");
    const pages: unknown = JSON.parse(
      command("gh", [
        "api",
        `repos/${repository}/actions/runs/${value.id}/attempts/${value.run_attempt}/jobs?per_page=100`,
        "--paginate",
        "--slurp",
      ]),
    );
    if (!Array.isArray(pages) || pages.length === 0) throw new Error("Missing audit job pages");
    const rows: Record<string, unknown>[] = [];
    let total: number | undefined;
    for (const page of pages) {
      if (
        !isRecord(page) ||
        !Array.isArray(page.jobs) ||
        !Number.isSafeInteger(page.total_count) ||
        Number(page.total_count) < 0
      )
        throw new Error("Independent audit job inventory is malformed");
      if (total === undefined) total = Number(page.total_count);
      if (total !== page.total_count)
        throw new Error("Independent audit pages changed during collection");
      for (const job of page.jobs) {
        if (
          !isRecord(job) ||
          !Number.isSafeInteger(job.id) ||
          Number(job.id) <= 0 ||
          job.run_id !== value.id ||
          job.run_attempt !== value.run_attempt ||
          job.head_sha !== sha
        )
          throw new Error("Independent audit has another source/run/attempt");
        rows.push(job);
      }
    }
    if (rows.length !== total || new Set(rows.map((job) => job.id)).size !== rows.length)
      throw new Error("Independent audit job inventory is incomplete or duplicated");
    const matching = rows.filter((job) => job.name === "level-deletion-audit / deletion-readiness");
    if (matching.length > 1) throw new Error("Independent audit job is ambiguous");
    const finalizers = rows.filter((job) => job.name === "qualified-source-final");
    if (finalizers.length > 1) throw new Error("Independent source finalizer is ambiguous");
    const current: unknown = JSON.parse(
      command("gh", ["api", `repos/${repository}/actions/runs/${value.id}`]),
    );
    if (
      matching.length === 1 &&
      finalizers.length === 1 &&
      finalizers[0].status === "completed" &&
      finalizers[0].conclusion === "success" &&
      hasExactSuccessfulIndependentAudit(current, matching[0], {
        repository,
        sourceRevision: sha,
        sourceTree,
        runId: Number(value.id),
        runAttempt: Number(value.run_attempt),
        jobId: Number(matching[0]!.id),
      })
    )
      return true;
  }
  return false;
}

function fileAt(sha: string, path: string): string | undefined {
  try {
    return command("git", ["show", `${sha}:${path}`]);
  } catch {
    return undefined;
  }
}

function filesAt(sha: string): Readonly<Record<string, string | undefined>> {
  return Object.fromEntries(legacyRouteWitnessPaths().map((path) => [path, fileAt(sha, path)]));
}

export interface GuardInputs {
  readonly baseSha: string | undefined;
  readonly candidateSha: string | undefined;
  readonly repository: string | undefined;
  readonly candidateAudit?: CallableAuditIdentity;
}

export function guardLegacyDeletion({
  baseSha,
  candidateSha,
  repository,
  candidateAudit,
}: GuardInputs): void {
  if (
    baseSha === undefined ||
    candidateSha === undefined ||
    !shaPattern.test(baseSha) ||
    !shaPattern.test(candidateSha)
  ) {
    throw new Error("Missing exact base or candidate SHA for legacy deletion guard");
  }
  if (repository === undefined || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error("Missing GitHub repository for legacy deletion guard");
  }
  ensureCommit(baseSha);
  ensureCommit(candidateSha);
  const changes = command("git", [
    "diff",
    "--name-status",
    "-M",
    baseSha,
    candidateSha,
    "--",
    "crates",
  ]);
  const removed = removedLegacyManifests(changes);
  const retiredRoutes = retiredLegacyRouteWitnesses(filesAt(baseSha), filesAt(candidateSha));
  if (removed.length === 0 && retiredRoutes.length === 0) {
    process.stdout.write("legacy deletion guard: no legacy manifest or route witness retired\n");
    return;
  }
  const guardedChanges = [
    ...removed.map((path) => `legacy crate manifest ${path}`),
    ...retiredRoutes.map((route) => `legacy route ${route}`),
  ];
  for (const sha of new Set([baseSha, candidateSha])) {
    let success: boolean;
    if (candidateAudit && sha === candidateSha && sha !== baseSha) {
      if (
        candidateAudit.repository !== repository ||
        candidateAudit.sourceRevision !== candidateSha ||
        candidateAudit.sourceTree !== command("git", ["rev-parse", `${candidateSha}^{tree}`]).trim()
      )
        throw new Error("Callable audit has another candidate identity");
      const run: unknown = JSON.parse(
        command("gh", ["api", `repos/${repository}/actions/runs/${candidateAudit.runId}`]),
      );
      const job: unknown = JSON.parse(
        command("gh", ["api", `repos/${repository}/actions/jobs/${candidateAudit.jobId}`]),
      );
      success = hasExactSuccessfulCallableAudit(run, job, candidateAudit);
    } else success = successfulIndependentAuditAt(repository, sha);
    if (!success) {
      throw new Error(
        `Retiring ${guardedChanges.join(", ")} requires an independently completed deletion audit ` +
          `at exact SHA ${sha}; missing or stale audit blocks deletion`,
      );
    }
  }
  process.stdout.write(
    `legacy deletion guard: exact base and candidate audits verified for ${guardedChanges.join(", ")}\n`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let candidateAudit: CallableAuditIdentity | undefined;
    if (
      process.env.RETIREMENT_FULL === "true" &&
      (process.env.CALLABLE_AUDIT_RESULT !== "success" || !process.env.CALLABLE_AUDIT_JOB_ID)
    )
      throw new Error("Retirement queue requires its current completed callable audit");
    if (process.env.CALLABLE_AUDIT_JOB_ID && process.env.RETIREMENT_FULL !== "true")
      throw new Error("Callable audit is outside the retirement queue domain");
    if (process.env.CALLABLE_AUDIT_JOB_ID) {
      if (
        process.env.GITHUB_EVENT_NAME !== "merge_group" ||
        process.env.CANDIDATE_SHA !== process.env.GITHUB_SHA ||
        process.env.GITHUB_WORKFLOW_SHA !== process.env.GITHUB_SHA ||
        command("git", ["rev-parse", "HEAD"]).trim() !== process.env.GITHUB_SHA ||
        !process.env.GITHUB_WORKFLOW_REF?.startsWith(
          `${process.env.GITHUB_REPOSITORY}/.github/workflows/check.yml@refs/heads/`,
        ) ||
        process.env.AUDIT_PLAN_SHA256 !== process.env.EXPECTED_PLAN_SHA256
      )
        throw new Error("Callable audit must bind the actual queue source and original plan");
      candidateAudit = {
        repository: process.env.GITHUB_REPOSITORY ?? "",
        sourceRevision: process.env.CANDIDATE_SHA ?? "",
        sourceTree: command("git", ["rev-parse", "HEAD^{tree}"]).trim(),
        runId: Number(process.env.GITHUB_RUN_ID),
        runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
        jobId: Number(process.env.CALLABLE_AUDIT_JOB_ID),
        planSha256: process.env.EXPECTED_PLAN_SHA256 ?? "",
      };
    }
    guardLegacyDeletion({
      baseSha: process.env.BASE_SHA,
      candidateSha: process.env.CANDIDATE_SHA,
      repository: process.env.GITHUB_REPOSITORY,
      candidateAudit,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`legacy deletion blocked: ${message}\n`);
    process.exitCode = 1;
  }
}
