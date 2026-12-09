/**
 * Pieces of `verify-content-mapper-bindings.ts` that do not talk to GitHub:
 * which fetch failures a retry may repeat, how close the cited artifacts are
 * to expiry, and the job summary.
 */

/** Attempts for one GitHub fetch. Verification failures are never retried. */
export const FETCH_ATTEMPTS = 3;
/** Delay before the second attempt; it doubles before each later one. */
export const FETCH_BACKOFF_MS = 5_000;
/** The run fails once a cited artifact expires within this many days. */
export const EXPIRY_MARGIN_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface FetchResult {
  status: number | null;
  stdout: Buffer;
  stderr: Buffer;
}

/**
 * Whether a failed `gh` call may succeed if repeated. An HTTP 4xx answer is
 * final (a missing run, artifact or log stays missing), except a timeout or a
 * rate limit. Anything else (5xx, a dropped stream, a reset connection) is a
 * transport failure.
 */
export function retryableFetchFailure(stderr: string): boolean {
  const status = /\bHTTP (\d{3})\b/u.exec(stderr);
  if (!status) return true;
  const code = Number(status[1]);
  return code >= 500 || code === 408 || code === 429;
}

/**
 * Runs `fetch` until it succeeds, fails with a final answer, or has failed
 * `attempts` times. Returns the last result; the caller decides what a
 * failure means.
 */
export function fetchWithRetry(
  label: string,
  fetch: () => FetchResult,
  {
    attempts = FETCH_ATTEMPTS,
    backoffMs = FETCH_BACKOFF_MS,
    sleep = sleepSync,
    log = (message: string) => console.error(message),
  }: {
    attempts?: number;
    backoffMs?: number;
    sleep?: (ms: number) => void;
    log?: (message: string) => void;
  } = {},
): FetchResult {
  let result = fetch();
  for (let attempt = 2; attempt <= attempts; attempt++) {
    if (result.status === 0 || !retryableFetchFailure(result.stderr.toString())) return result;
    const delay = backoffMs * 2 ** (attempt - 2);
    log(
      `${label}: fetch failed (${reason(result)}); attempt ${attempt}/${attempts} in ${delay / 1000}s`,
    );
    sleep(delay);
    result = fetch();
  }
  return result;
}

function reason({ status, stderr }: FetchResult): string {
  return stderr.toString().trim().split("\n")[0] || `exit ${status}`;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export interface CitedArtifact {
  /** Receipt label: workflow, run, attempt and artifact. */
  label: string;
  expiresAt: string;
}

export interface ExpiryCheck {
  nearest: CitedArtifact | null;
  daysLeft: number | null;
  /** Cited artifacts that expire within the margin, nearest first. */
  expiring: CitedArtifact[];
}

export function checkExpiry(
  artifacts: readonly CitedArtifact[],
  now: Date,
  marginDays = EXPIRY_MARGIN_DAYS,
): ExpiryCheck {
  const sorted = [...artifacts].sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  for (const { label, expiresAt } of sorted)
    if (Number.isNaN(Date.parse(expiresAt)))
      throw new Error(`${label}: artifact has no expiry date`);
  const nearest = sorted[0] ?? null;
  const limit = now.getTime() + marginDays * DAY_MS;
  return {
    nearest,
    daysLeft: nearest ? Math.floor((Date.parse(nearest.expiresAt) - now.getTime()) / DAY_MS) : null,
    expiring: sorted.filter(({ expiresAt }) => Date.parse(expiresAt) <= limit),
  };
}

export interface BindingRow {
  obligations: readonly string[];
  candidateSource: string;
  receipts: readonly {
    workflow: string;
    runId: number;
    runAttempt: number;
    job: string;
    artifact: string;
    expiresAt: string | null;
  }[];
}

export interface BindingReport {
  owners: number;
  bindings: readonly BindingRow[];
  expiry: ExpiryCheck;
  marginDays: number;
  failures: readonly string[];
}

const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
const day = (iso: string) => iso.slice(0, 10);

/** Markdown for `$GITHUB_STEP_SUMMARY`. */
export function renderBindingSummary(report: BindingReport, repo: string): string {
  const receipts = report.bindings.reduce((sum, { receipts }) => sum + receipts.length, 0);
  const obligations = report.bindings.reduce((sum, { obligations }) => sum + obligations.length, 0);
  const { nearest, daysLeft } = report.expiry;
  const lines = [
    "## Content Mapper v1 bindings",
    "",
    report.failures.length === 0
      ? "**Passed.** Every receipt was re-read from the run that produced it."
      : `**Failed** with ${report.failures.length} problem(s).`,
    "",
    `- Owner issues: ${report.owners} open`,
    `- Bindings: ${report.bindings.length} (${obligations} obligations), receipts: ${receipts}`,
    nearest
      ? `- Nearest artifact expiry: ${day(nearest.expiresAt)} (${daysLeft} days left), ${cell(nearest.label)}`
      : "- Nearest artifact expiry: unknown",
    `- The run fails once a cited artifact expires within ${report.marginDays} days; rebind before then.`,
  ];
  if (report.failures.length > 0) {
    lines.push("", "### Problems", "");
    for (const failure of report.failures) lines.push(`- ${cell(failure)}`);
  }
  if (report.expiry.expiring.length > 0) {
    lines.push("", `### Expiring within ${report.marginDays} days`, "");
    for (const { label, expiresAt } of report.expiry.expiring)
      lines.push(`- ${day(expiresAt)}: ${cell(label)}`);
  }
  lines.push(
    "",
    "### Bindings",
    "",
    "| Obligations | Candidate | Receipts |",
    "| --- | --- | --- |",
  );
  for (const { obligations: ids, candidateSource, receipts: rows } of report.bindings)
    lines.push(
      `| ${cell(ids.join(", "))} | \`${candidateSource.slice(0, 10)}\` | ${rows.length} |`,
    );
  lines.push(
    "",
    "### Receipts",
    "",
    "| Run | Job | Artifact | Expires |",
    "| --- | --- | --- | --- |",
  );
  const seen = new Set<string>();
  for (const { receipts: rows } of report.bindings)
    for (const receipt of rows) {
      const key = `${receipt.runId}/${receipt.runAttempt}/${receipt.job}/${receipt.artifact}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const run = `[${receipt.workflow.replace(".github/workflows/", "")} ${receipt.runId}/${receipt.runAttempt}](https://github.com/${repo}/actions/runs/${receipt.runId}/attempts/${receipt.runAttempt})`;
      lines.push(
        `| ${run} | ${cell(receipt.job)} | \`${receipt.artifact}\` | ${receipt.expiresAt ? day(receipt.expiresAt) : "missing"} |`,
      );
    }
  return `${lines.join("\n")}\n`;
}
