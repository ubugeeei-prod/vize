// Classifies recent workflow runs into one report: which scheduled workflows are
// red, which workflows fail on main, and how the merge queue is doing. Pure, so
// the report can be tested without the GitHub API.

export interface Run {
  readonly id: number;
  /** Attempt observed with the run's conclusion; later reruns are separate evidence. */
  readonly attempt: number;
  /** Workflow file, e.g. `.github/workflows/check.yml`. */
  readonly path: string;
  readonly event: string;
  readonly conclusion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly url: string;
}

export type ScheduleState = "chronic" | "failing" | "unstable" | "unknown" | "healthy";

export interface ScheduleHealth {
  readonly path: string;
  readonly state: ScheduleState;
  /** Consecutive failures ending at the newest decided run. */
  readonly streak: number;
  readonly failures: number;
  readonly decided: number;
  readonly lastSuccess: string | undefined;
  readonly latestFailure: Run | undefined;
}

export interface BranchHealth {
  readonly path: string;
  readonly failures: number;
  readonly decided: number;
  readonly latestFailed: boolean;
  readonly latestFailure: Run | undefined;
}

export interface QueueHealth {
  readonly event: string;
  readonly success: number;
  readonly failure: number;
  readonly cancelled: number;
  /** Minutes from creation to completion of successful runs, queue wait included. */
  readonly p50: number | undefined;
  readonly p90: number | undefined;
}

export interface Report {
  readonly schedules: readonly ScheduleHealth[];
  readonly main: readonly BranchHealth[];
  readonly mainDecidedRuns: number;
  readonly queue: readonly QueueHealth[];
}

export interface ReportContext {
  readonly generatedAt: string;
  readonly repository: string;
  readonly scheduleDays: number;
  readonly recentDays: number;
  readonly runUrl: string | undefined;
  /** Failed `job: step` lines of a run, by run id. */
  readonly failedJobs: ReadonlyMap<number, readonly string[]>;
  readonly sourceWarnings?: readonly string[];
}

/** Three reds in a row is a broken schedule, not a bad night. */
export const chronicStreak = 3;
const unstableRate = 0.2;
const failed = new Set(["failure", "timed_out", "startup_failure"]);

// Cancelled and skipped runs say nothing about the workflow's health.
function decided(runs: readonly Run[]): Run[] {
  return runs
    .filter((run) => run.conclusion === "success" || failed.has(run.conclusion ?? ""))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function groupByPath(runs: readonly Run[]): Map<string, Run[]> {
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    const group = groups.get(run.path);
    if (group) group.push(run);
    else groups.set(run.path, [run]);
  }
  return groups;
}

const isFailure = (run: Run): boolean => run.conclusion !== "success";

export function scheduleHealth(path: string, runs: readonly Run[]): ScheduleHealth {
  const newestFirst = decided(runs);
  const firstSuccess = newestFirst.findIndex((run) => !isFailure(run));
  const streak = firstSuccess < 0 ? newestFirst.length : firstSuccess;
  const failures = newestFirst.filter(isFailure).length;
  let state: ScheduleState = newestFirst.length === 0 ? "unknown" : "healthy";
  if (streak >= chronicStreak) state = "chronic";
  else if (streak > 0) state = "failing";
  else if (failures >= 2 && failures / newestFirst.length >= unstableRate) state = "unstable";
  return {
    path,
    state,
    streak,
    failures,
    decided: newestFirst.length,
    lastSuccess: newestFirst[firstSuccess]?.createdAt,
    latestFailure: newestFirst.find(isFailure),
  };
}

function branchHealth(path: string, runs: readonly Run[]): BranchHealth {
  const newestFirst = decided(runs);
  return {
    path,
    failures: newestFirst.filter(isFailure).length,
    decided: newestFirst.length,
    latestFailed: newestFirst.length > 0 && isFailure(newestFirst[0]!),
    latestFailure: newestFirst.find(isFailure),
  };
}

function percentile(sorted: readonly number[], fraction: number): number | undefined {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

function queueHealth(event: string, runs: readonly Run[]): QueueHealth {
  const count = (conclusion: string) => runs.filter((run) => run.conclusion === conclusion).length;
  const minutes = runs
    .filter((run) => run.conclusion === "success")
    .map((run) => (Date.parse(run.updatedAt) - Date.parse(run.createdAt)) / 60_000)
    .sort((a, b) => a - b);
  return {
    event,
    success: count("success"),
    failure: runs.filter((run) => failed.has(run.conclusion ?? "")).length,
    cancelled: count("cancelled"),
    p50: percentile(minutes, 0.5),
    p90: percentile(minutes, 0.9),
  };
}

const stateOrder: Readonly<Record<ScheduleState, number>> = {
  chronic: 0,
  failing: 1,
  unstable: 2,
  unknown: 3,
  healthy: 4,
};

export function buildReport(input: {
  readonly scheduled: readonly Run[];
  readonly mainPushes: readonly Run[];
  readonly checks: readonly Run[];
  /** Workflow files on the default branch. Runs of renamed or deleted files are history. */
  readonly workflowFiles: ReadonlySet<string>;
}): Report {
  const current = (runs: readonly Run[]) =>
    [...groupByPath(runs)].filter(([path]) => input.workflowFiles.has(path));
  const schedules = current(input.scheduled)
    .map(([path, runs]) => scheduleHealth(path, runs))
    .sort(
      (a, b) =>
        stateOrder[a.state] - stateOrder[b.state] ||
        b.streak - a.streak ||
        b.failures - a.failures ||
        a.path.localeCompare(b.path),
    );
  const mainHealth = current(input.mainPushes).map(([path, runs]) => branchHealth(path, runs));
  const main = mainHealth
    .filter((health) => health.failures > 0)
    .sort(
      (a, b) => b.failures / b.decided - a.failures / a.decided || a.path.localeCompare(b.path),
    );
  const queue = ["merge_group", "pull_request"].map((event) =>
    queueHealth(
      event,
      input.checks.filter((run) => run.event === event),
    ),
  );
  return {
    schedules,
    main,
    mainDecidedRuns: mainHealth.reduce((count, health) => count + health.decided, 0),
    queue,
  };
}

export const reportMarker = "<!-- workflow-health-report -->";
const statePattern = /<!-- workflow-health-state (\[.*?\]) -->/u;

/** Workflows a previous report listed as chronic, read back from its body. */
export function previousChronic(body: string): string[] {
  const match = statePattern.exec(body);
  if (!match) return [];
  try {
    const value: unknown = JSON.parse(match[1]!);
    return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

export interface Transitions {
  readonly broken: readonly string[];
  readonly recovered: readonly string[];
}

export function transitions(report: Report, previous: readonly string[]): Transitions {
  const chronic = report.schedules.filter((s) => s.state === "chronic").map((s) => s.path);
  const healthy = new Set(report.schedules.filter((s) => s.state === "healthy").map((s) => s.path));
  return {
    broken: chronic.filter((path) => !previous.includes(path)),
    recovered: previous.filter((path) => healthy.has(path)),
  };
}

const file = (path: string): string => path.replace(/^\.github\/workflows\//u, "");
const day = (timestamp: string | undefined): string => timestamp?.slice(0, 10) ?? "none in window";
const minutes = (value: number | undefined): string =>
  value === undefined ? "–" : `${value.toFixed(1)} min`;

function workflowLink(context: ReportContext, path: string): string {
  return `[\`${file(path)}\`](https://github.com/${context.repository}/actions/workflows/${file(path)})`;
}

function failureCell(context: ReportContext, run: Run | undefined): string {
  if (!run) return "–";
  const jobs = context.failedJobs.get(run.id) ?? [];
  const detail = jobs.length > 0 ? `<br>${jobs.map((job) => `\`${job}\``).join("<br>")}` : "";
  return `[${day(run.createdAt)} / attempt ${run.attempt}](${run.url}/attempts/${run.attempt})${detail}`;
}

function scheduleSection(report: Report, context: ReportContext): string[] {
  const unhealthy = report.schedules.filter((s) => s.state !== "healthy");
  const healthy = report.schedules.filter((s) => s.state === "healthy");
  const lines = [
    "## Scheduled workflows",
    "",
    `${unhealthy.length} of ${report.schedules.length} scheduled workflows are not healthy over the last ${context.scheduleDays} days. ` +
      `\`chronic\` means ${chronicStreak} or more consecutive failures.`,
    "",
  ];
  if (report.schedules.length === 0) {
    lines.push("No scheduled runs were observed; schedule health is unknown.", "");
  } else if (report.schedules.some((s) => s.state === "unknown")) {
    lines.push(
      "`unknown` means no successful or failed runs were observed; cancellations and skips establish no health.",
      "",
    );
  }
  if (unhealthy.length > 0) {
    lines.push(
      "| Workflow | State | Streak | Failed / decided | Last success | Latest failure |",
      "| --- | --- | ---: | ---: | --- | --- |",
      ...unhealthy.map(
        (s) =>
          `| ${workflowLink(context, s.path)} | ${s.state} | ${s.streak} | ${s.failures} / ${s.decided} | ${day(s.lastSuccess)} | ${failureCell(context, s.latestFailure)} |`,
      ),
      "",
    );
  }
  if (healthy.length > 0) {
    lines.push(
      `<details><summary>Healthy (${healthy.length})</summary>`,
      "",
      healthy.map((s) => `\`${file(s.path)}\``).join(", "),
      "",
      "</details>",
      "",
    );
  }
  return lines;
}

function mainSection(report: Report, context: ReportContext): string[] {
  const lines = ["## Main branch", ""];
  if (report.mainDecidedRuns === 0) {
    return [
      ...lines,
      "No successful or failed main push runs were observed; main health is unknown.",
      "",
    ];
  }
  if (report.main.length === 0) {
    return [
      ...lines,
      `No workflow failed on a push to main in the last ${context.recentDays} days.`,
      "",
    ];
  }
  return [
    ...lines,
    `Workflows that failed on a push to main in the last ${context.recentDays} days.`,
    "",
    "| Workflow | Failed / decided | Newest run | Latest failure |",
    "| --- | ---: | --- | --- |",
    ...report.main.map(
      (m) =>
        `| ${workflowLink(context, m.path)} | ${m.failures} / ${m.decided} | ${m.latestFailed ? "failed" : "passed"} | ${failureCell(context, m.latestFailure)} |`,
    ),
    "",
  ];
}

function queueSection(report: Report, context: ReportContext): string[] {
  return [
    "## Check",
    "",
    `Completed \`check.yml\` runs in the last ${context.recentDays} days. Durations are creation to completion of successful runs, so they include queue wait.`,
    "",
    "| Event | Success | Failure | Cancelled | Failure rate | p50 | p90 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...report.queue.map((q) => {
      const total = q.success + q.failure;
      const rate = total === 0 ? "–" : `${((q.failure / total) * 100).toFixed(0)}%`;
      return `| \`${q.event}\` | ${q.success} | ${q.failure} | ${q.cancelled} | ${rate} | ${minutes(q.p50)} | ${minutes(q.p90)} |`;
    }),
    "",
  ];
}

export function renderReport(
  report: Report,
  context: ReportContext,
  previous: readonly string[] = [],
): string {
  const healthy = new Set(report.schedules.filter((s) => s.state === "healthy").map((s) => s.path));
  // An unstable or unobserved day must not erase a chronic incident before recovery.
  const chronic = [
    ...new Set([
      ...previous,
      ...report.schedules.filter((s) => s.state === "chronic").map((s) => s.path),
    ]),
  ].filter((path) => !healthy.has(path));
  const source = context.runUrl ? ` by [this run](${context.runUrl})` : "";
  return [
    reportMarker,
    `<!-- workflow-health-state ${JSON.stringify(chronic)} -->`,
    `Generated ${context.generatedAt}${source} from \`tools/ci/commands/workflow-health.ts\`. This body is rewritten daily; a comment is added only when a schedule becomes chronic or recovers.`,
    "",
    ...(context.sourceWarnings?.length
      ? [
          "## Observation limits",
          "",
          ...context.sourceWarnings.map((warning) => `- ${warning}`),
          "",
        ]
      : []),
    ...scheduleSection(report, context),
    ...mainSection(report, context),
    ...queueSection(report, context),
  ]
    .join("\n")
    .trimEnd()
    .concat("\n");
}

export function renderTransitions(change: Transitions, context: ReportContext): string | undefined {
  if (change.broken.length === 0 && change.recovered.length === 0) return undefined;
  const list = (paths: readonly string[]) => paths.map((path) => workflowLink(context, path));
  const lines: string[] = [];
  if (change.broken.length > 0) {
    lines.push(
      `Now chronic (${chronicStreak}+ consecutive scheduled failures): ${list(change.broken).join(", ")}`,
    );
  }
  if (change.recovered.length > 0) lines.push(`Recovered: ${list(change.recovered).join(", ")}`);
  return lines.join("\n\n");
}
