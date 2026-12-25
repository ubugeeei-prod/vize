// Where a workflow's runner time goes: minutes and queue wait per runner class and
// per job family, averaged over a sample of runs. Pure, so it is testable offline.

export interface Job {
  readonly name: string;
  readonly conclusion: string | null;
  readonly labels: readonly string[];
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
}

export interface Cost {
  readonly key: string;
  readonly jobs: number;
  /** Execution minutes of this group in an average run. */
  readonly minutesPerRun: number;
  readonly jobsPerRun: number;
  readonly duration: Quantiles;
  /** Minutes between a job's creation and its start: time spent waiting for a runner. */
  readonly queue: Quantiles;
}

export interface Quantiles {
  readonly p50: number;
  readonly p90: number;
  readonly max: number;
}

export interface CostReport {
  readonly runs: number;
  readonly jobsPerRun: number;
  readonly minutesPerRun: number;
  readonly runners: readonly Cost[];
  readonly families: readonly Cost[];
}

interface Timed {
  readonly family: string;
  readonly runner: string;
  readonly duration: number;
  readonly queue: number;
}

/** `Rust tests (Compiler)` and `Rust tests (Type checker)` are one family. */
export function jobFamily(name: string): string {
  return name.replace(/\s*\([^()]*\)/gu, "").trim();
}

function quantiles(values: readonly number[]): Quantiles {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
  return { p50: at(0.5), p90: at(0.9), max: sorted.at(-1) ?? 0 };
}

function cost(key: string, jobs: readonly Timed[], runs: number): Cost {
  return {
    key,
    jobs: jobs.length,
    minutesPerRun: jobs.reduce((total, job) => total + job.duration, 0) / runs,
    jobsPerRun: jobs.length / runs,
    duration: quantiles(jobs.map((job) => job.duration)),
    queue: quantiles(jobs.map((job) => job.queue)),
  };
}

function grouped(jobs: readonly Timed[], key: (job: Timed) => string, runs: number): Cost[] {
  const groups = new Map<string, Timed[]>();
  for (const job of jobs) {
    const group = groups.get(key(job));
    if (group) group.push(job);
    else groups.set(key(job), [job]);
  }
  return [...groups]
    .map(([name, members]) => cost(name, members, runs))
    .sort((a, b) => b.minutesPerRun - a.minutesPerRun || a.key.localeCompare(b.key));
}

/** Each inner list is one run's jobs. Skipped and never-started jobs cost nothing. */
export function summarizeCost(runs: readonly (readonly Job[])[]): CostReport {
  const minute = 60_000;
  const timed = runs.flat().flatMap((job): Timed[] => {
    if (job.conclusion === "skipped" || !job.startedAt || !job.completedAt) return [];
    const started = Date.parse(job.startedAt);
    return [
      {
        family: jobFamily(job.name),
        runner: job.labels.join(",") || "unlabelled",
        duration: (Date.parse(job.completedAt) - started) / minute,
        // A re-queued job can report a start before its creation.
        queue: Math.max(0, started - Date.parse(job.createdAt)) / minute,
      },
    ];
  });
  const count = Math.max(1, runs.length);
  return {
    runs: runs.length,
    jobsPerRun: timed.length / count,
    minutesPerRun: timed.reduce((total, job) => total + job.duration, 0) / count,
    runners: grouped(timed, (job) => job.runner, count),
    families: grouped(timed, (job) => job.family, count),
  };
}

const fixed = (value: number) => value.toFixed(1);

function row(entry: Cost): string {
  const name = entry.key.replaceAll("|", "\\|");
  return `| ${name} | ${fixed(entry.jobsPerRun)} | ${fixed(entry.minutesPerRun)} | ${fixed(entry.duration.p50)} / ${fixed(entry.duration.p90)} | ${fixed(entry.queue.p50)} / ${fixed(entry.queue.p90)} / ${fixed(entry.queue.max)} |`;
}

export function renderCost(report: CostReport, title: string, families = 25): string {
  const header = [
    "| Jobs per run | Minutes per run | Duration p50 / p90 | Queue p50 / p90 / max |",
    "| ---: | ---: | ---: | ---: |",
  ];
  const rest = report.families.slice(families);
  const restMinutes = rest.reduce((total, entry) => total + entry.minutesPerRun, 0);
  return [
    `## ${title}`,
    "",
    `${report.runs} runs sampled: ${fixed(report.jobsPerRun)} executed jobs and ${fixed(report.minutesPerRun)} runner-minutes per run. All times are minutes.`,
    "",
    "### By runner",
    "",
    `| Runner ${header[0]}`,
    `| --- ${header[1]}`,
    ...report.runners.map(row),
    "",
    "### By job family",
    "",
    `| Job family ${header[0]}`,
    `| --- ${header[1]}`,
    ...report.families.slice(0, families).map(row),
    ...(rest.length > 0
      ? ["", `${rest.length} smaller families add ${fixed(restMinutes)} minutes per run.`]
      : []),
    "",
  ].join("\n");
}
