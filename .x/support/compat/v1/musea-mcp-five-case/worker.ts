import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { integrationCombinations } from "../musea-five-case/plan.ts";
import { writeMuseaProject } from "../musea-five-case/project.ts";
import { assertSourcesUnchanged, runProjectCommand } from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import { applyViteEdit, VITE_VUE_FIXTURES, type ViteCombination } from "../vite-five-case/plan.ts";
import { viteLayout, type ViteProject, type ViteToolchain } from "../vite-five-case/project.ts";
import { capture, installPackage, PLAIN, portable } from "../vite-five-case/run.ts";
import { artPath, askedVariant, mcpExpectation, type McpObservation } from "./expected.ts";
import type { McpRun } from "./session.ts";

const SERVER = "node_modules/@vizejs/musea-mcp-server";

/** One `musea-mcp` of the project, with the edit of a live session. */
async function serve(
  target: ViteProject,
  runtime: string,
  art: string,
  variant: string,
  component: string,
  malformed?: string,
): Promise<McpRun> {
  const output = path.join(target.workspace, "answers.json");
  const broken = path.join(target.workspace, "malformed.txt");
  if (malformed) writeFileSync(broken, malformed);
  const run = await runProjectCommand(
    [
      path.join(import.meta.dirname, "session.ts"),
      path.join(runtime, SERVER, "dist/cli.mjs"),
      target.workspace,
      target.probe,
      art,
      variant,
      component,
      output,
      ...(malformed ? [broken] : []),
    ],
    target.workspace,
    PLAIN,
  );
  assert.deepEqual(run, { status: 0, signal: null, stdout: "", stderr: "" });
  return portable(target, JSON.parse(readFileSync(output, "utf8")) as McpRun, []);
}

async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<McpObservation> {
  const expected = mcpExpectation(combination);
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const art = artPath(combination, topology);
      const component = viteLayout(combination, topology).probe;
      const row = (name: string) =>
        expected.cases
          .find((item) => item.case === name)!
          .rows.find((item) => item.topology === topology)!;
      const project = (name: string) =>
        writeMuseaProject(
          path.join(directory, combination.id, topology, name),
          {
            ...toolchain,
            plugin: path.join(toolchain.runtime, "node_modules/@vizejs/vite-plugin-musea"),
          },
          combination,
          topology,
          name === "boundary",
        );
      const served = (["positive", "negative", "boundary"] as const).map((name) =>
        slot(async () => {
          const target = project(name);
          const { source } = row(name);
          if (name === "negative") writeFileSync(target.probe, source);
          const variant = askedVariant(name === "boundary");
          const { status, phases } = await serve(
            target,
            toolchain.runtime,
            art,
            variant,
            component,
          );
          assertSourcesUnchanged(target.workspace, [
            { file: path.relative(target.workspace, target.probe), text: source },
          ]);
          assert.equal(phases.length, 1);
          row(name).observed = { status, ...phases[0]! };
        }),
      );
      const live = slot(async () => {
        const target = project("live");
        const authored = readFileSync(target.probe, "utf8");
        const malformed = applyViteEdit(authored, row("malformed-edit").edit!);
        const variant = askedVariant(false);
        const { status, phases } = await serve(
          target,
          toolchain.runtime,
          art,
          variant,
          component,
          malformed,
        );
        // The repair is the inverse edit, so the author's file is back.
        assert.equal(applyViteEdit(malformed, row("repair").edit!), authored);
        assert.equal(readFileSync(target.probe, "utf8"), authored);
        const [positive, broken, repaired, ...more] = phases;
        assert.deepEqual(more, []);
        assert.deepEqual(repaired!.answers, positive!.answers);
        row("malformed-edit").observed = { status, ...broken! };
        row("repair").observed = { status, ...repaired! };
      });
      await Promise.all([...served, live]);
    }),
  );
  return expected;
}

/** The packages of the checkout in one gallery project, which the server reads. */
const PACKAGES = {
  "@vizejs/vite-plugin": "builders/vite",
  "@vizejs/vite-plugin-musea": "gallery/adapters/vite-plugin",
  "@vizejs/musea-mcp-server": "gallery/mcp",
};

/** argv: <checkout> <installed workspace> <output> [platform package] */
async function main(): Promise<void> {
  const [checkout, workspace, output, platformPackage] = process.argv.slice(2);
  assert.ok(checkout && workspace && output);
  const combinations = integrationCombinations(buildV1SupportMatrix());
  const toolchains = new Map(
    [...new Set(combinations.map(({ vue }) => vue))].map((vue) => {
      const runtime = path.join(workspace, VITE_VUE_FIXTURES[vue]!);
      for (const [name, directory] of Object.entries(PACKAGES))
        installPackage(path.join(checkout, directory), name, runtime);
      return [vue, { runtime, plugin: path.join(runtime, SERVER) }];
    }),
  );
  await capture(
    "musea-mcp",
    output,
    toolchains.values(),
    platformPackage,
    (_token, directory, slot) =>
      Promise.all(
        combinations.map((combination) =>
          observe(combination, toolchains.get(combination.vue)!, directory, slot),
        ),
      ),
  );
}

if (isEntrypoint(import.meta.url)) await main();
