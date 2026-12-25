import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { assertSourcesUnchanged, runProjectCommand } from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import { applyViteEdit, type ViteCombination } from "../vite-five-case/plan.ts";
import { viteLayout, type ViteProject, type ViteToolchain } from "../vite-five-case/project.ts";
import { capture, installPackage, PLAIN, portable, withoutStack } from "../vite-five-case/run.ts";
import type { NuxtSession } from "./dev.ts";
import { nuxtExpectation, type NuxtBuild, type NuxtObservation } from "./expected.ts";
import type { NuxtPage } from "./page.ts";
import { NUXT_VUE_FIXTURES, nuxtCombinations } from "./plan.ts";
import { writeNuxtProject } from "./project.ts";

const module = (name: string) => path.join(import.meta.dirname, name);
const read = <Value>(file: string) => JSON.parse(readFileSync(file, "utf8")) as Value;
const QUIET = { ...PLAIN, NUXT_TELEMETRY_DISABLED: "1" };

type Reported = { token: string; error?: string; bundle?: string; modules?: string[] };

/** One `nuxt build`, then its server's page, hydrated in a DOM. */
async function build(project: ViteProject, runtime: string, token: string): Promise<NuxtBuild> {
  const report = path.join(project.workspace, "report.jsonl");
  const { status, signal, stdout, stderr } = await runProjectCommand(
    [path.join(project.root, "node_modules/nuxt/bin/nuxt.mjs"), "build"],
    project.root,
    { ...QUIET, V1_NUXT_REPORT: report },
  );
  assert.equal(signal, null);
  assert.ok(existsSync(report), stdout + stderr);
  const seen = readFileSync(report, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Reported);
  for (const row of seen) assert.equal(row.token, token, "each bundle used the image under test");
  const failed = seen.find((row) => row.error !== undefined);
  if (failed)
    return portable(project, { status: status!, output: null, error: withoutStack(failed.error!) });
  const page = path.join(project.workspace, "page.json");
  const run = await runProjectCommand(
    [module("page.ts"), runtime, project.root, page],
    project.root,
  );
  assert.deepEqual(run, { status: 0, signal: null, stdout: "", stderr: "" }, stdout + stderr);
  const owned = (ids: string[]) =>
    ids
      .map((id) => id.replaceAll("\\", "/"))
      .filter((id) => id.startsWith(project.workspace.replaceAll("\\", "/")))
      .filter((id) => !/\?|\/(?:\.nuxt|node_modules)\//u.test(id));
  return portable(project, {
    status: status!,
    output: {
      bundles: seen
        .map((row) => ({ name: row.bundle!, modules: owned(row.modules!) }))
        .toSorted((left, right) => (left.name < right.name ? -1 : 1)),
      page: read<NuxtPage>(page),
    },
    error: null,
  });
}

const served = (code: string | null) =>
  code?.replace(/__hmrUpdateType = "[a-z-]+"/u, '__hmrUpdateType = "<kind>"');

async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  token: string,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<NuxtObservation> {
  const expected = nuxtExpectation(combination);
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const row = (name: string) =>
        expected.cases
          .find((item) => item.case === name)!
          .rows.find((item) => item.topology === topology)!;
      const project = (name: string) =>
        writeNuxtProject(
          path.join(directory, combination.id, topology, name),
          toolchain,
          combination,
          topology,
          name === "boundary",
        );
      const builds = (["positive", "negative", "boundary"] as const).map((name) =>
        slot(async () => {
          const target = project(name);
          const { source } = row(name);
          if (name === "negative") writeFileSync(target.probe, source);
          const observed = await build(target, toolchain.runtime, token);
          assertSourcesUnchanged(target.workspace, [
            { file: path.relative(target.workspace, target.probe), text: source },
          ]);
          row(name).observed = observed;
        }),
      );
      const live = slot(async () => {
        const target = project("live");
        const authored = readFileSync(target.probe, "utf8");
        const malformed = applyViteEdit(authored, row("malformed-edit").edit!);
        const broken = path.join(target.workspace, "malformed.vue");
        const output = path.join(target.workspace, "session.json");
        writeFileSync(broken, malformed);
        const { root, probe } = viteLayout(combination, topology);
        // Nuxt's Vite root is the source directory; a file outside it has its real path.
        const source = `${root}/src/`;
        const place = target.workspace.replaceAll("\\", "/").replace(/^\/?/u, "/");
        const url = probe.startsWith(source)
          ? probe.slice(source.length - 1)
          : `/@fs${place}/${probe}`;
        const run = await runProjectCommand(
          [module("dev.ts"), target.root, target.probe, url, broken, output],
          target.root,
          QUIET,
        );
        assert.equal(run.status, 0, run.stdout + run.stderr);
        // The repair is the inverse edit, so the author's file is back.
        assert.equal(applyViteEdit(malformed, row("repair").edit!), authored);
        assert.equal(readFileSync(target.probe, "utf8"), authored);
        const { positive, malformed: refused, repaired } = read<NuxtSession>(output);
        assert.deepEqual(repaired.page, positive.page);
        row("malformed-edit").observed = portable(target, refused);
        row("repair").observed = portable(target, {
          page: repaired.page,
          status: repaired.module.status,
          restored: served(repaired.module.code) === served(positive.module.code),
        });
      });
      await Promise.all([...builds, live]);
    }),
  );
  return expected;
}

/** The packages of the checkout that one Nuxt project gets, module first. */
const PACKAGES = {
  "@vizejs/nuxt": "npm/framework/nuxt",
  "@vizejs/vite-plugin": "npm/builder/vite",
};

/** argv: <checkout> <installed workspace> <output> [platform package] [combination] */
async function main(): Promise<void> {
  const [checkout, workspace, output, platformPackage, only] = process.argv.slice(2);
  assert.ok(checkout && workspace && output);
  const toolchains = new Map(
    Object.entries(NUXT_VUE_FIXTURES).map(([vue, fixture]) => {
      const runtime = path.join(workspace, fixture);
      for (const [name, directory] of Object.entries(PACKAGES).toReversed())
        installPackage(path.join(checkout, directory), name, runtime);
      return [vue, { runtime, plugin: path.join(runtime, "node_modules/@vizejs/nuxt") }];
    }),
  );
  await capture("nuxt", output, toolchains.values(), platformPackage, (token, directory, slot) =>
    Promise.all(
      nuxtCombinations(buildV1SupportMatrix())
        .filter(({ id }) => !only || id === only)
        .map((combination) =>
          observe(combination, toolchains.get(combination.vue)!, token, directory, slot),
        ),
    ),
  );
}

if (isEntrypoint(import.meta.url)) await main();
