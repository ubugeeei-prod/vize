import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { displayCommand, toolArgs, typecheckCorpusGlobs } from "./tool-matrix-command.ts";
import { collectTypecheckerAuthoredPaths, collectVueInputPaths } from "./tool-matrix-inputs.ts";
import { validateTypecheckerOutput } from "./tool-matrix-typechecker.ts";
import { runTypecheckCommand } from "./typecheck-command-runner.ts";
import { compareTypecheckDiagnostics } from "./typecheck-divergence.ts";
import type { MatrixProject } from "./tool-matrix-command.ts";
import type { MutationObservation, MutationRun } from "./typecheck-divergence-mutation-delta.ts";

export interface MutationProject extends MatrixProject {
  readonly id: string;
  readonly expectedVueFileCount: number;
  readonly typecheckPerformance: NonNullable<MatrixProject["typecheckPerformance"]> & {
    readonly hangTimeoutMs: number;
  };
}

export interface MutationTools {
  readonly vizeLaunch: { readonly command: string; readonly prefix: readonly string[] };
  readonly vueTsc: { readonly path: string };
  readonly baselineArgs: readonly string[];
  readonly documentedDifferences: unknown;
}

export interface MutationTarget extends MutationTools {
  readonly project: MutationProject;
  readonly fixtureRoot: string;
  readonly file: string;
}

interface RunEvidence extends MutationRun {
  readonly parsed?: unknown;
  readonly output?: string;
}

export async function observeMutationState({
  name,
  project,
  fixtureRoot,
  file,
  sourcePath,
  vizeLaunch,
  vueTsc,
  baselineArgs,
  documentedDifferences,
}: MutationTarget & {
  readonly name: string;
  readonly sourcePath: string;
}): Promise<MutationObservation> {
  const sourceSha256 = sha256(readFileSync(sourcePath));
  const vize = await runVizeTypecheck(project, fixtureRoot, vizeLaunch);
  assertSourceUnchanged(name, file, sourcePath, sourceSha256, "Vize");
  const baseline = await runVueTsc(project, fixtureRoot, vueTsc, baselineArgs);
  assertSourceUnchanged(name, file, sourcePath, sourceSha256, "vue-tsc");
  return {
    sourceSha256,
    vize,
    baseline,
    comparison: compareTypecheckDiagnostics({
      projectId: project.id,
      cwd: fixtureRoot,
      vizeReport: vize.parsed,
      vueTscOutput: baseline.output,
      documentedDifferences,
    }),
  };
}

async function runVizeTypecheck(
  project: MutationProject,
  fixtureRoot: string,
  launch: MutationTools["vizeLaunch"],
): Promise<RunEvidence> {
  const args = [...launch.prefix, ...toolArgs(project, "typechecker", "<compiler-output>")];
  const result = await runTypecheckCommand(launch.command, args, {
    cwd: fixtureRoot,
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
    maxBuffer: 1024 * 1024 * 1024,
    timeoutMs: project.typecheckPerformance.hangTimeoutMs,
  });
  if (result.error != null) {
    throw new Error(`Vize mutation run failed: ${errorMessage(result.error)}`);
  }
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`Vize mutation run exited with unsupported status ${result.status}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout ?? "");
  } catch (error) {
    throw new Error(`Vize mutation run emitted invalid JSON: ${errorMessage(error)}`);
  }
  validateTypecheckerOutput(
    project,
    parsed,
    result.status,
    collectVueInputPaths(fixtureRoot, typecheckCorpusGlobs(project)),
    collectTypecheckerAuthoredPaths(fixtureRoot),
  );
  return executionEvidence({
    command: displayCommand(launch.command, args),
    exitCode: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    parsed,
  });
}

async function runVueTsc(
  project: MutationProject,
  fixtureRoot: string,
  vueTsc: MutationTools["vueTsc"],
  args: readonly string[],
): Promise<RunEvidence> {
  const result = await runTypecheckCommand(vueTsc.path, args, {
    cwd: fixtureRoot,
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
    maxBuffer: 1024 * 1024 * 1024,
    timeoutMs: project.typecheckPerformance.hangTimeoutMs,
  });
  if (result.error != null) {
    throw new Error(`vue-tsc mutation run failed: ${errorMessage(result.error)}`);
  }
  if (result.status === null || ![0, 1, 2].includes(result.status)) {
    throw new Error(`vue-tsc mutation run exited with unsupported status ${result.status}`);
  }
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return executionEvidence({
    command: displayCommand(vueTsc.path, args),
    exitCode: result.status,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}`,
  });
}

function executionEvidence({
  command,
  exitCode,
  stdout,
  stderr,
  parsed,
  output,
}: {
  readonly command: string;
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly parsed?: unknown;
  readonly output?: string;
}): RunEvidence {
  return {
    command,
    exitCode,
    stdoutSha256: sha256(stdout),
    stderrSha256: sha256(stderr),
    ...(parsed == null ? {} : { parsed }),
    ...(output == null ? {} : { output }),
  };
}

function assertSourceUnchanged(
  state: string,
  file: string,
  sourcePath: string,
  expectedSha256: string,
  tool: string,
): void {
  const actual = sha256(readFileSync(sourcePath));
  if (actual !== expectedSha256) {
    throw new Error(`${tool} mutated ${file} during seeded ${state} oracle run`);
  }
}

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
