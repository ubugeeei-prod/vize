import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { locks } from "./literal-style-pins.ts";
import { decode, json, run, sha, workDeadline, writeJson } from "./literal-style-io.ts";

type SourceContext = {
  readonly sourceSha: string;
  readonly sourceTree: string;
  readonly expectedLocks?: Readonly<Record<string, string>>;
  readonly workDeadlineMs?: number;
};
export type FinalSourceState = {
  readonly expectedSource: string;
  readonly expectedTree: string;
  readonly head: string | null;
  readonly tree: string | null;
  readonly status: string | null;
  readonly diffBytes: number | null;
  readonly lockFiles: Readonly<
    Record<string, { expected: string; actual: string | null; bytes: number | null }>
  >;
  readonly errors: readonly string[];
  readonly matchesExpected: boolean;
  readonly absoluteDeadline: number;
  readonly completedAt: number;
  readonly deadlineExceeded: boolean;
};

export function retainFinalSource(
  source: string,
  artifacts: string,
  context: SourceContext,
): FinalSourceState {
  const startedAt = Date.now();
  const finalDeadline = Math.min(
    startedAt + 120000,
    (context.workDeadlineMs ?? workDeadline()) + 120000,
  );
  const checkDeadline = (): void => {
    if (Date.now() >= finalDeadline) throw new Error("Complete final-source deadline reached");
  };
  checkDeadline();
  mkdirSync(artifacts, { recursive: true });
  checkDeadline();
  writeJson(join(artifacts, "final-source-started.json"), {
    source,
    startedAt,
    absoluteDeadline: finalDeadline,
    finalizationBudgetMs: 120000,
    workContinuationAllowed: false,
  });
  const errors: string[] = [];
  const failed = (label: string, error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    errors.push(`${label}: ${message}`);
    try {
      writeJson(join(artifacts, `${label}.file.json`), { complete: false, error: message });
    } catch (receiptError: unknown) {
      errors.push(
        `${label} failure receipt: ${receiptError instanceof Error ? receiptError.message : "unavailable"}`,
      );
    }
  };
  const execute = (args: readonly string[], name: string): Buffer | null => {
    try {
      checkDeadline();
      const bytes = run("git", args, source, artifacts, name, process.env, {
        childTimeoutMs: 15000,
        absoluteDeadlineMs: finalDeadline,
      });
      checkDeadline();
      return bytes;
    } catch (error: unknown) {
      failed(name, error);
      return null;
    }
  };
  const headBytes = execute(["rev-parse", "HEAD", "HEAD^{tree}"], "final-source-head");
  const statusBytes = execute(
    ["status", "--porcelain=v1", "--untracked-files=all"],
    "final-source-status",
  );
  const diffBytes = execute(
    ["diff", "--binary", "--full-index", "--diff-algorithm=myers", "HEAD", "--"],
    "final-source-diff",
  );
  const lockFiles: Record<
    string,
    { expected: string; actual: string | null; bytes: number | null }
  > = {};
  for (const [path, expected] of Object.entries(context.expectedLocks ?? locks)) {
    const label = "final-lock-" + path.replaceAll("/", "-");
    try {
      checkDeadline();
      const bytes = readFileSync(join(source, path));
      checkDeadline();
      writeFileSync(join(artifacts, `${label}.bin`), bytes);
      checkDeadline();
      const actual = sha(bytes);
      checkDeadline();
      writeJson(join(artifacts, `${label}.file.json`), {
        path,
        bytes: bytes.length,
        sha256: actual,
        expected,
      });
      checkDeadline();
      lockFiles[path] = { expected, actual, bytes: bytes.length };
    } catch (error: unknown) {
      failed(label, error);
      lockFiles[path] = { expected, actual: null, bytes: null };
    }
  }
  let head: string | null = null;
  let tree: string | null = null;
  let status: string | null = null;
  try {
    checkDeadline();
    if (headBytes !== null) {
      const pair = decode(headBytes).trim().split("\n");
      if (pair.length !== 2 || pair.some((value) => !/^[a-f0-9]{40}$/.test(value)))
        throw new Error("Invalid final source identity");
      const [first, second] = pair;
      if (first === undefined || second === undefined)
        throw new Error("Missing final source identity");
      head = first;
      tree = second;
    }
    if (statusBytes !== null) status = decode(statusBytes);
    checkDeadline();
  } catch (error: unknown) {
    failed("final-source-decode", error);
  }
  const completedAt = Date.now();
  const deadlineExceeded = completedAt >= finalDeadline;
  if (deadlineExceeded) errors.push("Complete final-source deadline reached");
  const matchesExpected =
    !deadlineExceeded &&
    errors.length === 0 &&
    head === context.sourceSha &&
    tree === context.sourceTree &&
    status === "" &&
    diffBytes?.length === 0 &&
    Object.values(lockFiles).every((lock) => lock.actual === lock.expected);
  let state: FinalSourceState = {
    expectedSource: context.sourceSha,
    expectedTree: context.sourceTree,
    head,
    tree,
    status,
    diffBytes: diffBytes?.length ?? null,
    lockFiles,
    errors,
    matchesExpected,
    absoluteDeadline: finalDeadline,
    completedAt,
    deadlineExceeded,
  };
  writeJson(join(artifacts, "final-source-state.json"), json(state));
  const afterWrite = Date.now();
  if (afterWrite >= finalDeadline && !state.deadlineExceeded) {
    errors.push("Final state retention completed after the full deadline");
    state = { ...state, matchesExpected: false, deadlineExceeded: true, completedAt: afterWrite };
    // Reporting refusal cannot authorize further qualification work.
    writeJson(join(artifacts, "final-source-state.json"), json(state));
  }
  return state;
}

export function assertFinalSource(state: FinalSourceState): void {
  assert.equal(
    state.matchesExpected,
    true,
    "complete final source/status/diff and all lock bytes must match",
  );
}

export async function withFinalSource<T>(
  work: () => Promise<T>,
  source: string,
  artifacts: string,
  context: SourceContext,
): Promise<T> {
  let outcome: { ok: true; value: T } | { ok: false; error: unknown };
  try {
    outcome = { ok: true, value: await work() };
  } catch (error: unknown) {
    outcome = { ok: false, error };
  }
  let retention: { ok: true } | { ok: false; error: unknown };
  try {
    const state = retainFinalSource(source, artifacts, context);
    if (outcome.ok) assertFinalSource(state);
    retention = { ok: true };
  } catch (error: unknown) {
    retention = { ok: false, error };
    try {
      writeJson(join(artifacts, "final-source-retention.error.json"), {
        error: error instanceof Error ? error.message : String(error),
        originalWorkFailurePreserved: !outcome.ok,
      });
    } catch {
      try {
        process.stderr.write("Final source verification failed; retention receipt unavailable\n");
      } catch {
        // Reporting failure cannot replace the original work or retention error.
      }
    }
  }
  if (!outcome.ok) throw outcome.error;
  if (!retention.ok) throw retention.error;
  return outcome.value;
}
