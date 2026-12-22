import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../command-runtime.ts";
import { checkProjects, type CheckProject } from "./check-five-case.ts";
import {
  applyProjectStep,
  assertSourcesUnchanged,
  captureProjects,
  runProjectCommand,
  writeProjectFiles,
} from "./project-five-case-worker.ts";

// The TypeScript API server prints this when its input closes before its `exit`
// request is handled. The two race, so the line cannot be part of a receipt.
const teardown = "error handling method 'exit': EOF\n";

async function observe(
  launcher: string,
  workspace: string,
  expected: CheckProject,
  teardowns: string[],
) {
  const cwd = path.join(workspace, `vue-${expected.vue}`, expected.combination.replace("/", "-"));
  mkdirSync(cwd);
  writeFileSync(path.join(cwd, "tsconfig.json"), JSON.stringify(expected.tsconfig));
  const run = async (files: CheckProject["control"]["files"], label: string) => {
    const { status, signal, stdout, stderr } = await runProjectCommand(
      [launcher, "check", "--format", "json"],
      cwd,
    );
    assert.equal(signal, null, label + stderr);
    let progress = stderr
      .replaceAll("\r\n", "\n")
      .replace(/(?<= under ).*(?=\.\.\.\n)/u, "<project>");
    if (progress.endsWith(teardown)) {
      teardowns.push(label);
      progress = progress.slice(0, -teardown.length);
    }
    assertSourcesUnchanged(cwd, files);
    return {
      status,
      progress,
      report: JSON.parse(stdout) as CheckProject["control"]["report"],
    };
  };
  const cases: CheckProject["cases"] = [];
  for (const step of expected.cases) {
    applyProjectStep(cwd, expected.cases[0]!.files, step);
    cases.push({ ...step, ...(await run(step.files, step.id)) } as CheckProject["cases"][number]);
  }
  writeProjectFiles(cwd, expected.control.files);
  const control = {
    ...expected.control,
    ...(await run(expected.control.files, `${expected.combination} control`)),
  } as CheckProject["control"];
  return { ...expected, cases, control };
}

if (isEntrypoint(import.meta.url))
  await captureProjects(async (launcher, workspace) => {
    const teardowns: string[] = [];
    const projects = await Promise.all(
      checkProjects().map((project) => observe(launcher, workspace, project, teardowns)),
    );
    // Runs whose TypeScript server also printed `teardown` while it shut down.
    return { projects, teardowns: teardowns.toSorted() };
  });
