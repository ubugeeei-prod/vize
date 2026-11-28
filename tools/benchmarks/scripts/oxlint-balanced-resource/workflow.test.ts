import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { SPEC } from "./design.ts";
import { ARTIFACT_PATHS } from "./artifacts.ts";

interface Step {
  name?: string;
  "working-directory"?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
}
interface Job {
  if?: string;
  uses?: string;
  permissions?: unknown;
  "runs-on"?: unknown;
  "timeout-minutes"?: unknown;
  steps?: Step[];
}
interface Input {
  options?: string[];
  [key: string]: unknown;
}
interface Workflow {
  permissions: unknown;
  concurrency: unknown;
  env: unknown;
  on: {
    pull_request?: unknown;
    workflow_dispatch?: { inputs: Record<string, Input> };
    workflow_call?: unknown;
  };
  jobs: Record<string, Job>;
}
function required<T>(value: T | undefined): T {
  assert.notEqual(value, undefined);
  return value as T;
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
test("explicit resource scope retains every original job, flag, default and concurrency rule", () => {
  const baseTree =
    process.env.GITHUB_ACTIONS === "true" ? path.join(path.dirname(root), "A") : root;
  const original = spawnSync(
    "/usr/bin/git",
    ["show", `${SPEC.base}:.github/workflows/03-ci-walltime.yml`],
    { cwd: baseTree, encoding: "utf8" },
  );
  assert.equal(original.status, 0, original.stderr);
  const before = parse(original.stdout) as Workflow;
  const current = parse(
    readFileSync(path.join(root, ".github/workflows/03-ci-walltime.yml"), "utf8"),
  ) as Workflow;
  assert.deepEqual(current.permissions, before.permissions);
  assert.deepEqual(current.concurrency, before.concurrency);
  assert.deepEqual(current.env, before.env);
  assert.deepEqual(current.on.pull_request, before.on.pull_request);
  const oldInputs = required(before.on.workflow_dispatch).inputs;
  const newInputs = required(current.on.workflow_dispatch).inputs;
  assert.deepEqual(Object.keys(newInputs), Object.keys(oldInputs));
  assert.deepEqual(newInputs.component, {
    ...oldInputs.component,
    options: [...required(required(oldInputs.component).options), "oxlint-resources"],
  });
  for (const name of Object.keys(oldInputs).filter((name) => name !== "component"))
    assert.deepEqual(newInputs[name], oldInputs[name]);
  const { "oxlint-resources": resource, ...unchanged } = current.jobs;
  assert.ok(resource);
  assert.deepEqual(unchanged, before.jobs);
  assert.equal(resource.uses, "./.github/workflows/03-oxlint-resources.yml");
  assert.deepEqual(resource.permissions, { contents: "read", actions: "read" });
  const context = {
    github: { event_name: "workflow_dispatch", event: {}, head_ref: "" },
    inputs: { component: "oxlint-resources" },
    startsWith: (value: string, prefix: string) => value.startsWith(prefix),
  };
  const accepts = (expression: string): boolean =>
    Boolean(
      runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ""), context, { timeout: 100 }),
    );
  assert.equal(accepts(required(resource.if)), true);
  for (const job of Object.values(unchanged))
    assert.equal(
      accepts(required(job.if)),
      false,
      "resource-only scope must schedule no ordinary job",
    );
});
test("reusable resource job has only the real mac source-only scope and read-only authority", () => {
  const workflow = parse(
    readFileSync(path.join(root, ".github/workflows/03-oxlint-resources.yml"), "utf8"),
  ) as Workflow;
  assert.deepEqual(workflow.on, { workflow_call: {} });
  assert.deepEqual(workflow.permissions, { contents: "read", actions: "read" });
  assert.deepEqual(Object.keys(workflow.jobs), ["source-only-darwin"]);
  const job = required(workflow.jobs["source-only-darwin"]);
  assert.equal(job["runs-on"], SPEC.runnerClass);
  assert.equal(job["timeout-minutes"], 60);
  const steps = required(job.steps);
  assert.deepEqual(
    steps.slice(0, 3).map((step) => required(step.with).ref),
    ["${{ env.DRIVER_SHA }}", SPEC.base, SPEC.head],
  );
  assert.equal(required(steps[3]?.with)["node-version"], SPEC.node.slice(1));
  const strict = steps.find(
    (step) => step.name === "Strict-check the complete owned controller and preload",
  );
  assert.ok(strict);
  assert.equal(strict["working-directory"], "D");
  assert.equal(
    strict.run,
    "node tools/support/typescript/check-project.ts tools/benchmarks/scripts/oxlint-balanced-resource/tsconfig.json",
  );
  assert.ok(
    steps
      .filter((step) => step.uses)
      .every((step) =>
        /^(actions\/checkout|actions\/setup-node|actions\/upload-artifact)@[a-f0-9]{40}$/.test(
          required(step.uses),
        ),
      ),
  );
  for (const step of steps)
    assert.doesNotMatch(String(step.run ?? ""), /\b(cargo|rustc|rustup|napi|publish|release)\b/);
  assert.equal(steps.at(-1)?.if, "always()");
  assert.equal(required(steps.at(-1)?.with)["retention-days"], 90);
  assert.deepEqual(
    String(required(steps.at(-1)?.with).path)
      .trim()
      .split("\n"),
    ARTIFACT_PATHS,
  );
  assert.equal(steps.at(-2)?.if, "always()");
  assert.match(steps.at(-2)?.run ?? "", /cli\.ts inventory --out evidence$/);
});
test("canonical strict checker resolves its project from its owning root even when invoked from another cwd", () => {
  const result = spawnSync(
    process.execPath,
    [
      path.join(root, "tools/support/typescript/check-project.ts"),
      "tools/benchmarks/scripts/oxlint-balanced-resource/tsconfig.json",
    ],
    { cwd: path.dirname(root), encoding: "utf8", timeout: 30000 },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.error, undefined);
});
