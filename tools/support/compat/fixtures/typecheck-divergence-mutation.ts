import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

export {
  buildSeededMutation,
  seededMutationDiagnostic,
} from "./typecheck-divergence-mutation-source.ts";
import { summarizeMutationObservations } from "./typecheck-divergence-mutation-delta.ts";
import { observeMutationState } from "./typecheck-divergence-mutation-runner.ts";
import type { TypecheckDiagnostic } from "./typecheck-divergence-input.ts";
import type {
  MutationObservation,
  MutationObservationSummary,
} from "./typecheck-divergence-mutation-delta.ts";
import type { MutationTarget } from "./typecheck-divergence-mutation-runner.ts";

export async function executeSeededMutationOracle({
  project,
  fixtureRoot,
  file,
  cleanSource,
  brokenSource,
  diagnostic,
  vizeLaunch,
  vueTsc,
  baselineArgs,
  documentedDifferences,
}: MutationTarget & {
  readonly cleanSource: string;
  readonly brokenSource: string;
  readonly diagnostic: TypecheckDiagnostic;
}): Promise<MutationObservationSummary> {
  const sourcePath = resolve(fixtureRoot, file);
  let result: MutationObservationSummary | undefined;
  let primaryError: unknown;
  try {
    writeFileSync(sourcePath, cleanSource);
    const clean = await observe({ name: "clean" });
    writeFileSync(sourcePath, brokenSource);
    const broken = await observe({ name: "broken" });
    writeFileSync(sourcePath, cleanSource);
    const repaired = await observe({ name: "repaired" });
    result = summarizeMutationObservations({
      clean,
      broken,
      repaired,
      cleanSource,
      brokenSource,
      diagnostic,
    });
  } catch (error) {
    primaryError = error;
  }

  try {
    restoreSource(sourcePath, cleanSource);
  } catch (restoreError) {
    // A restore failure must not swallow the reason the oracle failed: the
    // shard artifact records that message as `unusableReason`.
    if (primaryError != null) {
      throw new AggregateError(
        [primaryError, restoreError],
        `${errorMessage(primaryError)}; ${errorMessage(restoreError)}`,
      );
    }
    throw restoreError;
  }
  if (primaryError != null) throw primaryError;
  return result!;

  async function observe({ name }: { readonly name: string }): Promise<MutationObservation> {
    return observeMutationState({
      name,
      project,
      fixtureRoot,
      file,
      sourcePath,
      vizeLaunch,
      vueTsc,
      baselineArgs,
      documentedDifferences,
    });
  }
}

function restoreSource(sourcePath: string, cleanSource: string): void {
  try {
    writeFileSync(sourcePath, cleanSource);
  } catch (error) {
    throw new Error(`Seeded mutation oracle could not restore ${sourcePath}`, { cause: error });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
