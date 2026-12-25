import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../command-runtime.ts";
import { MAPPER_LINK_TARGET, mapperProjects, type MapperProject } from "./mapper-five-case.ts";
import {
  applyProjectStep,
  assertSourcesUnchanged,
  captureProjects,
  runProjectCommand,
  writeProjectFiles,
} from "./project-five-case-worker.ts";

async function observe(launcher: string, workspace: string, expected: MapperProject) {
  const mode = path.join(workspace, `vue-${expected.vue}`);
  const cwd = path.join(mode, expected.combination.replace("/", "-"));
  for (const directory of ["node_modules", "src", MAPPER_LINK_TARGET])
    mkdirSync(path.join(cwd, directory), { recursive: true });
  symlinkSync(path.join("..", MAPPER_LINK_TARGET), path.join(cwd, "src/symlink"), "dir");
  // TypeScript resolves the mapper named in tsconfig.json as an installed package.
  symlinkSync(
    path.dirname(path.dirname(launcher)),
    path.join(cwd, "node_modules/vize"),
    "junction",
  );
  writeFileSync(path.join(cwd, "tsconfig.json"), JSON.stringify(expected.tsconfig));
  const compiler = path.join(mode, "node_modules/typescript/bin/tsc");
  const run = async (files: MapperProject["control"]["files"], label: string) => {
    const { status, signal, stdout, stderr } = await runProjectCommand(
      [compiler, "--runExternalCode", "--pretty", "false", "-p", "tsconfig.json"],
      cwd,
    );
    assert.deepEqual({ signal, stderr }, { signal: null, stderr: "" }, label + stdout);
    assertSourcesUnchanged(cwd, files);
    return { status, stdout: stdout.replaceAll("\r\n", "\n") };
  };
  const cases: MapperProject["cases"] = [];
  for (const step of expected.cases) {
    applyProjectStep(cwd, expected.cases[0]!.files, step);
    cases.push({ ...step, ...(await run(step.files, step.id)) } as MapperProject["cases"][number]);
  }
  writeProjectFiles(cwd, expected.control.files);
  const control = {
    ...expected.control,
    ...(await run(expected.control.files, `${expected.combination} control`)),
  } as MapperProject["control"];
  return { ...expected, cases, control };
}

if (isEntrypoint(import.meta.url))
  await captureProjects(async (launcher, workspace) => ({
    projects: await Promise.all(
      mapperProjects().map((project) => observe(launcher, workspace, project)),
    ),
  }));
