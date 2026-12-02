// Build the T1 denominator from source plans before any product observations.
// Original valid/error cases and conditional full-suite writers stay included.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { positiveInteger } from "./deletion-evidence-schema.ts";
import { sourcePackScope, type VerifiedSourceScope } from "./deletion-source-scope.ts";
import { gitSha } from "./qualified-source-schema.ts";
import { sha256 } from "./sha256.ts";

export const t1WriterPaths = [
  "tests/differential/typechecker-bundle.ts",
  "tests/tooling/differential-compiler-api-execution.test.ts",
  "tests/tooling/differential-compiler-cli.test.mjs",
  "tests/tooling/differential-formatter-cli.test.mjs",
  "tests/tooling/differential-linter-api-execution.test.ts",
  "tests/tooling/differential-lsp-cli.test.ts",
] as const;

// These files define the shared writer or exercise synthetic bundles in private
// temporary directories. They do not publish production acceptance coordinates.
const nonProducerReferences = new Set([
  "tests/differential/bundle.ts",
  "tests/differential/deletion-source-catalog.ts",
  "tests/tooling/deletion-evidence.test.ts",
  "tests/tooling/differential-native-acceptance.test.ts",
  "tests/tooling/qualified-source-catalog.test.ts",
  "tests/tooling/qualified-t1-checkpoint.test.ts",
  "tests/tooling/typechecker-differential.test.ts",
]);

export function validateT1WriterPaths(paths: readonly string[]): string[] {
  const actual = paths.filter((file) => !nonProducerReferences.has(file)).toSorted();
  assert.deepEqual(actual, [...t1WriterPaths], "unreviewed or missing source bundle writer");
  return actual;
}

function git(repoRoot: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
}

export function enumerateT1WriterPaths(repoRoot: string): string[] {
  // Search the source separately from the artifact inventory. A newly added
  // writer requires an explicit source review, even if it publishes no bundle.
  // The index includes tracked files outside a sparse working cone; the source
  // catalog's clean-checkout predicate binds that index to the intended HEAD.
  return validateT1WriterPaths(
    git(repoRoot, ["grep", "--cached", "-l", "-F", "writeBundleEntry"]).split("\n").filter(Boolean),
  );
}

export interface T1SourceCatalog {
  scope: VerifiedSourceScope;
  writers: { path: string; sha256: string; callsite: { line: number; column: number } }[];
}

export function t1WriterCallsite(source: string): { line: number; column: number } {
  // Current producers use one direct named import/call, with the compiler API
  // template expanding its three source contracts. New calls, aliases or writer
  // reference shapes require explicit review instead of silently retaining an
  // old expected pack set. This is deliberately stricter than arbitrary JS.
  const references = source.match(/\bwriteBundleEntry\b/g) ?? [];
  const calls = [...source.matchAll(/(?<![\w$.])writeBundleEntry\s*\(/g)];
  assert.equal(references.length, 2, "unreviewed writer references in source file");
  assert.equal(calls.length, 1, "unreviewed writer callsite in source file");
  const offset = calls[0]!.index;
  return {
    line: source.slice(0, offset).split("\n").length,
    column: offset - source.lastIndexOf("\n", offset - 1),
  };
}

export async function buildT1SourceCatalog(input: {
  repoRoot: string;
  sourceRevision: string;
  runId: number;
  runAttempt: number;
}): Promise<T1SourceCatalog> {
  const sourceRevision = gitSha(input.sourceRevision, "source catalog revision");
  assert.equal(
    git(input.repoRoot, ["rev-parse", "HEAD"]),
    sourceRevision,
    "source checkout differs",
  );
  assert.equal(
    git(input.repoRoot, ["status", "--porcelain", "--untracked-files=no"]),
    "",
    "source catalog requires unchanged tracked source",
  );
  const writers = enumerateT1WriterPaths(input.repoRoot).map((file) => {
    const bytes = fs.readFileSync(path.join(input.repoRoot, file));
    return {
      path: file,
      sha256: sha256(bytes),
      callsite: t1WriterCallsite(bytes.toString("utf8")),
    };
  });
  const { t1SourcePackPlans } = await import("./deletion-source-plan-inputs.ts");
  const packs = t1SourcePackPlans().map((plan) =>
    sourcePackScope(
      plan.product,
      plan.pack,
      plan.load(path.join(input.repoRoot, plan.manifest), input.repoRoot),
    ),
  );
  return {
    scope: {
      schema: "vize.deletion-source-scope",
      version: 1,
      sourceRevision,
      tier: "T1",
      runId: positiveInteger(input.runId, "source catalog run"),
      runAttempt: positiveInteger(input.runAttempt, "source catalog attempt"),
      packs: packs.sort((a, b) => `${a.product}/${a.pack}`.localeCompare(`${b.product}/${b.pack}`)),
    },
    writers,
  };
}
