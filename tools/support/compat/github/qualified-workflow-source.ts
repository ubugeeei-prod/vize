import assert from "node:assert/strict";
import { jsonRecord } from "../../../../tests/differential/deletion-evidence-schema.ts";

export type QualifiedWorkflowJob = {
  name?: string;
  if?: string;
  uses?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  with?: Record<string, unknown>;
  strategy?: { matrix?: unknown };
};
type Input = { default?: unknown; type?: string; required?: boolean };
export type QualifiedWorkflow = {
  on?: {
    workflow_call?: { inputs?: Record<string, Input> };
    workflow_dispatch?: { inputs?: Record<string, Input> };
  };
  jobs: Record<string, QualifiedWorkflowJob>;
};

const text = (value: unknown, label: string): string | undefined => {
  assert.ok(value === undefined || typeof value === "string", label);
  return value;
};
function inputs(value: unknown): { inputs?: Record<string, Input> } | undefined {
  if (value === undefined) return undefined;
  if (value === null) return {};
  const event = jsonRecord(value, "source workflow event");
  if (event.inputs === undefined) return {};
  return {
    inputs: Object.fromEntries(
      Object.entries(jsonRecord(event.inputs, "source inputs")).map(([id, value]) => {
        const input = jsonRecord(value, "source input");
        assert.ok(
          input.required === undefined || typeof input.required === "boolean",
          "typed source input requirement",
        );
        return [
          id,
          {
            ...("default" in input ? { default: input.default } : {}),
            type: text(input.type, "source input type"),
            required: input.required,
          },
        ];
      }),
    ),
  };
}

/** Validate every field the pre-run graph consumes; preserve matrix/input values as unknown. */
export function qualifiedWorkflowFromUnknown(value: unknown): QualifiedWorkflow {
  const source = jsonRecord(value, "source workflow");
  const rawJobs = jsonRecord(source.jobs, "source jobs");
  const jobs: Record<string, QualifiedWorkflowJob> = {};
  for (const [id, value] of Object.entries(rawJobs)) {
    const raw = jsonRecord(value, `source job ${id}`);
    const needs = raw.needs;
    assert.ok(
      needs === undefined ||
        typeof needs === "string" ||
        (Array.isArray(needs) && needs.every((name) => typeof name === "string")),
      "typed source dependencies required",
    );
    let outputs: Record<string, string> | undefined;
    if (raw.outputs !== undefined) {
      outputs = Object.fromEntries(
        Object.entries(jsonRecord(raw.outputs, "source outputs")).map(([key, value]) => {
          assert.ok(typeof value === "string", "typed source output expression required");
          return [key, value];
        }),
      );
    }
    jobs[id] = {
      name: text(raw.name, "source job name"),
      if: text(raw.if, "source job condition"),
      uses: text(raw.uses, "source reusable call"),
      needs,
      outputs,
      with: raw.with === undefined ? undefined : jsonRecord(raw.with, "source call inputs"),
      strategy:
        raw.strategy === undefined
          ? undefined
          : { matrix: jsonRecord(raw.strategy, "source strategy").matrix },
    };
  }
  const on = source.on === undefined ? undefined : jsonRecord(source.on, "source workflow events");
  return {
    jobs,
    on:
      on === undefined
        ? undefined
        : {
            workflow_call: inputs(on.workflow_call),
            workflow_dispatch: inputs(on.workflow_dispatch),
          },
  };
}
