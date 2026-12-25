import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { assertSourcesUnchanged, runProjectCommand } from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import {
  viteExpectation,
  type ViteBuild,
  type ViteMalformed,
  type ViteObservation,
  type ViteRepaired,
} from "./expected.ts";
import type { ViteHost } from "./hosts.ts";
import type { VitePage } from "./page.ts";
import {
  applyViteEdit,
  VITE_VUE_FIXTURES,
  viteCombinations,
  type ViteCombination,
  type ViteTopology,
} from "./plan.ts";
import { writeViteProject, type ViteProject, type ViteToolchain } from "./project.ts";
import { capture, installPackage, PLAIN, portable, withoutStack } from "./run.ts";
import type { ViteSession } from "./session.ts";

const module = (name: string) => path.join(import.meta.dirname, name);
const read = <Value>(file: string) => JSON.parse(readFileSync(file, "utf8")) as Value;

/** One `vite build`, then the built page itself in a DOM. */
async function build(project: ViteProject, runtime: string, token: string): Promise<ViteBuild> {
  const report = path.join(project.workspace, "report.json");
  const { status, signal } = await runProjectCommand(
    [path.join(project.root, "node_modules/vite/bin/vite.js"), "build"],
    project.root,
    { ...PLAIN, V1_VITE_REPORT: report },
  );
  assert.equal(signal, null);
  const seen = read<{ token: string; error?: string; files: string[]; modules: string[] }>(report);
  assert.equal(seen.token, token, "the build compiled with the image under test");
  if (seen.error !== undefined)
    return portable(project, {
      status: status!,
      output: null,
      error: withoutStack(seen.error),
    });
  const dist = path.join(project.root, "dist");
  const page = path.join(project.workspace, "page.json");
  const run = await runProjectCommand(
    [module("page.ts"), runtime, path.join(dist, "app.js"), page],
    project.root,
  );
  assert.deepEqual(run, { status: 0, signal: null, stdout: "", stderr: "" });
  const owned = seen.modules
    .filter((id) => id.startsWith(project.workspace) && !id.includes("?"))
    .map((id) => id.replaceAll("\\", "/"));
  return portable(project, {
    status: status!,
    output: {
      files: seen.files,
      modules: owned,
      css: seen.files.includes("index.css")
        ? readFileSync(path.join(dist, "index.css"), "utf8").trimEnd()
        : null,
      page: read<VitePage>(page),
    },
    error: null,
  });
}

/**
 * Everything but the HMR kind, which the repair rightly changes. Vue 2.7 says it
 * with one more export, which also renames a local and moves the source map.
 */
const served = (code: string | null, host: ViteHost | null) =>
  host === "vue2"
    ? code
        ?.replace(/^export const _rerender_only = true;?\n/mu, "")
        .replace("_rerender_only: _rerender_only2", "_rerender_only")
        .replace("(_rerender_only2)", "(_rerender_only)")
        .replace(/\n\/\/# sourceMappingURL=data:\S+\s*$/u, "")
        .trimEnd()
    : code?.replace(/__hmrUpdateType = "[a-z-]+"/u, '__hmrUpdateType = "<kind>"');

async function session(
  project: ViteProject,
  malformed: string,
  host: ViteHost | null,
): Promise<{ malformed: ViteMalformed; repaired: ViteRepaired }> {
  const broken = path.join(project.workspace, "malformed.vue");
  const output = path.join(project.workspace, "session.json");
  writeFileSync(broken, malformed);
  const run = await runProjectCommand(
    [module("session.ts"), project.root, project.probe, broken, output],
    project.root,
    PLAIN,
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const observed = read<ViteSession>(output);
  assert.equal(observed.positive.status, 200);
  return portable(project, {
    malformed: observed.malformed,
    repaired: {
      message: observed.repaired.message,
      status: observed.repaired.served.status,
      restored:
        served(observed.repaired.served.code, host) === served(observed.positive.code, host),
    },
  });
}

async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  token: string,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<ViteObservation> {
  const expected = viteExpectation(combination);
  const rows = (name: string) => expected.cases.find((row) => row.case === name)!.rows;
  const project = (name: string, topology: ViteTopology, boundary = false) =>
    writeViteProject(
      path.join(directory, combination.id, topology, name),
      toolchain,
      combination,
      topology,
      boundary,
    );
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const row = (name: string) => rows(name).find((item) => item.topology === topology)!;
      const builds = (["positive", "negative", "boundary"] as const).map((name) =>
        slot(async () => {
          const target = project(name, topology, name === "boundary");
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
        const target = project("live", topology);
        const authored = readFileSync(target.probe, "utf8");
        const malformed = applyViteEdit(authored, row("malformed-edit").edit!);
        const observed = await session(target, malformed, combination.host);
        // The repair is the inverse edit, so the author's file is back.
        assert.equal(applyViteEdit(malformed, row("repair").edit!), authored);
        assert.equal(readFileSync(target.probe, "utf8"), authored);
        row("malformed-edit").observed = observed.malformed;
        row("repair").observed = observed.repaired;
      });
      await Promise.all([...builds, live]);
    }),
  );
  return expected;
}

/** argv: <plugin package> <installed workspace> <output> [platform package] [combination] */
async function main(): Promise<void> {
  const [plugin, workspace, output, platformPackage, only] = process.argv.slice(2);
  assert.ok(plugin && workspace && output);
  const toolchains = new Map(
    Object.entries(VITE_VUE_FIXTURES).map(([vue, fixture]) => {
      const runtime = path.join(workspace, fixture);
      const installed = installPackage(plugin, "@vizejs/vite-plugin", runtime);
      return [vue, { runtime, plugin: installed }];
    }),
  );
  await capture("vite", output, toolchains.values(), platformPackage, (token, directory, slot) =>
    Promise.all(
      viteCombinations(buildV1SupportMatrix())
        .filter(({ id }) => !only || id === only)
        .map((combination) =>
          observe(combination, toolchains.get(combination.vue)!, token, directory, slot),
        ),
    ),
  );
}

if (isEntrypoint(import.meta.url)) await main();
