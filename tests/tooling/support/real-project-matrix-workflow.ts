import { readAutomationPrograms } from "./automation-source.ts";
import assert from "node:assert/strict";
import { parse } from "yaml";

import { readRepoFile } from "./github-workflows.ts";

export type WorkflowStep = {
  "continue-on-error"?: boolean;
  env?: Record<string, string>;
  if?: string;
  id?: string;
  name?: string;
  run?: string;
  shell?: string;
  "timeout-minutes"?: number;
  uses?: string;
  with?: Record<string, unknown>;
};

export type WorkflowJob = {
  outputs?: Record<string, string>;
  if?: string;
  needs?: string | string[];
  uses?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  name?: string;
  permissions?: Record<string, string>;
  "runs-on"?: string;
  steps?: WorkflowStep[];
  strategy?: {
    "fail-fast"?: boolean;
    "max-parallel"?: number;
    matrix?: string | { shard?: number[]; observer?: string[] };
  };
  "timeout-minutes"?: number;
};

export type RealProjectMatrixWorkflow = {
  concurrency?: { "cancel-in-progress"?: boolean; group?: string };
  jobs?: Record<string, WorkflowJob>;
  on?: {
    schedule?: Array<{ cron?: string }>;
    workflow_dispatch?: { inputs?: Record<string, unknown> };
  };
  permissions?: Record<string, string>;
};

export const shardSummaryCommandPath =
  "tools/ci/commands/github/publish-real-project-shard-summary.ts";

export function readRealProjectMatrixWorkflow(): RealProjectMatrixWorkflow {
  return parse(
    readAutomationPrograms(".github", "workflows", "real-project-matrix.yml"),
  ) as RealProjectMatrixWorkflow;
}

export function readCanonicalCorpusWorkflow(): RealProjectMatrixWorkflow {
  return parse(
    readAutomationPrograms(".github", "workflows", "07-canonical-corpus.yml"),
  ) as RealProjectMatrixWorkflow;
}

export function readDivergenceWorkflow(): RealProjectMatrixWorkflow {
  return parse(
    readAutomationPrograms(".github", "workflows", "07-canonical-corpus-divergence.yml"),
  ) as RealProjectMatrixWorkflow;
}

export function realProjectMatrixSteps(): WorkflowStep[] {
  return readRealProjectMatrixWorkflow().jobs?.["real-project-matrix"]?.steps ?? [];
}

export function findStep(steps: WorkflowStep[], name: string): WorkflowStep {
  const step = steps.find((candidate) => candidate.name === name);
  assert.ok(step, `Missing '${name}' step`);
  return step;
}

export function readShardSummaryScript(): string {
  return readRepoFile(...shardSummaryCommandPath.split("/"));
}
