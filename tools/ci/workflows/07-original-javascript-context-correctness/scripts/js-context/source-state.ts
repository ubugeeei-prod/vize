import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, type Custody } from "./custody.ts";
import { array, record, sha, text, writeJson } from "./values.ts";
export function sourceState(
  context: Custody,
  source: string,
  artifacts: string,
  phase: "before" | "after",
  specification: Record<string, unknown>,
): boolean {
  const directory = join(artifacts, `source-${phase}`);
  mkdirSync(directory);
  const deadline =
    phase === "after" ? Math.min(context.deadline + 120000, Date.now() + 120000) : context.deadline;
  const errors: string[] = [];
  let identity: string | null = null,
    status: string | null = null,
    diff: string | null = null;
  const capture = (label: string, argv: readonly string[]): string | null => {
    try {
      return git(context, source, argv, join(directory, label), deadline);
    } catch (error: unknown) {
      errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };
  identity = capture("identity", ["rev-parse", "HEAD", "HEAD^{tree}"]);
  status = capture("status", ["status", "--porcelain=v1", "--untracked-files=all"]);
  diff = capture("diff", [
    "diff",
    "--binary",
    "--full-index",
    "--no-ext-diff",
    "--no-textconv",
    "--diff-algorithm=myers",
    "HEAD",
    "--",
  ]);
  const locks: Record<string, unknown> = {};
  for (const raw of array(specification.locks, "four source locks")) {
    const entry = record(raw, "lock"),
      path = text(entry.file, "lock path");
    try {
      const bytes = readFileSync(join(source, path));
      writeFileSync(join(directory, path.replaceAll("/", "-") + ".raw"), bytes, { flag: "wx" });
      locks[path] = { expected: entry.sha256, actual: sha(bytes), bytes: bytes.length };
      if (sha(bytes) !== entry.sha256) errors.push(`${path}: changed`);
    } catch (error: unknown) {
      locks[path] = { error: error instanceof Error ? error.message : String(error) };
      errors.push(`${path}: unreadable`);
    }
  }
  const expected = record(specification.source, "source");
  const matches =
    errors.length === 0 &&
    identity === `${expected.head}\n${expected.tree}\n` &&
    status === "" &&
    diff === "" &&
    Object.keys(locks).length === 4;
  writeJson(join(directory, "receipt.json"), {
    source: realpathSync(source),
    phase,
    expected,
    identity,
    status,
    diff,
    locks,
    errors,
    matches,
    workContinuationAllowed: phase !== "after",
    deadline,
  });
  return matches;
}
