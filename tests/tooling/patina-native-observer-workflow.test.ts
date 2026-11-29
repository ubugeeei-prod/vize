import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, parseDocument } from "yaml";

import { readRepoFile } from "./support/github-workflows.ts";

function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function manualExperiment(source: string): void {
  const workflow = record(parse(source));
  const events = record(workflow.on);
  assert.deepEqual(Object.keys(events), ["workflow_dispatch"]);
  const inputs = record(record(events.workflow_dispatch).inputs);
  assert.deepEqual(Object.keys(inputs).sort(), ["base_sha", "head_sha"]);
  for (const name of ["base_sha", "head_sha"]) {
    const input = record(inputs[name]);
    assert.equal(input.required, true);
    assert.equal(input.type, "string");
  }
  const jobs = record(workflow.jobs);
  assert.deepEqual(Object.keys(jobs), ["observe"]);
  assert.equal(record(jobs.observe).if, "github.event_name == 'workflow_dispatch'");
}

void test("the historical native API experiment runs only from explicit source dispatch", () => {
  const source = readRepoFile(".github/workflows/03-patina-native.yml");
  manualExperiment(source);
  const changed: [readonly string[], unknown][] = [
    [["on", "pull_request"], { types: ["synchronize"] }],
    [["on", "push"], {}],
    [["on", "merge_group"], {}],
    [["on", "workflow_dispatch", "inputs", "base_sha", "required"], false],
    [["on", "workflow_dispatch", "inputs", "head_sha", "type"], "choice"],
    [["jobs", "observe", "if"], "true"],
    [["jobs", "observe", "if"], "github.head_ref == 'p1/patina-native-observer-20261128'"],
  ];
  for (const [path, value] of changed) {
    const document = parseDocument(source);
    document.setIn([...path], value);
    assert.throws(() => manualExperiment(document.toString()));
  }
});

void test("manual observation does not replace ordinary pull-request and merge checks", () => {
  const workflow = record(parse(readRepoFile(".github/workflows/check.yml")));
  const events = record(workflow.on);
  assert.ok(Object.hasOwn(events, "pull_request"));
  assert.ok(Object.hasOwn(events, "merge_group"));
});
