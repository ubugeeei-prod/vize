/** Summaries keep sequential wall/CPU and per-process RSS distinct. */
import assert from "node:assert/strict";
import { median } from "./typecheck-corpus-pair-parse.ts";

type ProcessMetric = { wallMs: number; time: { userS: number; sysS: number; maxRssKb: number } };
export type ProcessCohort = {
  round: number;
  role: "base" | "head";
  samples: ProcessMetric[];
  wallMs: number;
  cpuMs: number;
};

export function summarizePublicProcesses(
  cohorts: ProcessCohort[],
  versions: Record<"base" | "head", string>,
  rounds: number,
  projectCount: number,
) {
  return Object.fromEntries(
    (["base", "head"] as const).map((role) => {
      const selected = cohorts.filter((cohort) => cohort.role === role);
      assert.equal(selected.length, rounds * 2);
      assert(selected.every((cohort) => cohort.samples.length === projectCount));
      return [
        role,
        {
          version: versions[role],
          cohorts: selected.length,
          processInvocations: selected.length * projectCount,
          medianWallMs: median(selected.map((cohort) => cohort.wallMs)),
          medianCpuMs: median(selected.map((cohort) => cohort.cpuMs)),
          maxProcessRssKiB: Math.max(
            ...selected.flatMap((cohort) => cohort.samples.map((sample) => sample.time.maxRssKb)),
          ),
        },
      ];
    }),
  );
}

export function publicProcessReport(
  summaries: ReturnType<typeof summarizePublicProcesses>,
  metadata: { scope: string; wallMeaning: string; rssMeaning: string },
  digest: string,
  sfcs: number,
  projectCount: number,
) {
  const lines = [
    "# Published Content Mapper process pair",
    "",
    metadata.scope,
    "",
    `Source: ${digest}; ${sfcs} distinct SFCs / ${projectCount} sequential processes per cohort.`,
    "",
    "| Role | Version | Cohorts | Median host wall (ms) | Median CPU (ms) | Max process RSS (KiB) |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
  ];
  for (const role of ["base", "head"] as const) {
    const row = summaries[role]!;
    lines.push(
      `| ${role} | ${row.version} | ${row.cohorts} | ${row.medianWallMs.toFixed(1)} | ${row.medianCpuMs.toFixed(1)} | ${row.maxProcessRssKiB} |`,
    );
  }
  lines.push(
    "",
    metadata.wallMeaning,
    "",
    metadata.rssMeaning,
    "",
    "Reference/control/repair, program coverage, package integrity and input-digest checks passed. All raw invocations are retained. No v1 qualification credit added.",
  );
  return lines.join("\n") + "\n";
}

export function processRoleOrder(round: number) {
  return round % 2 === 0
    ? (["base", "head", "head", "base"] as const)
    : (["head", "base", "base", "head"] as const);
}
