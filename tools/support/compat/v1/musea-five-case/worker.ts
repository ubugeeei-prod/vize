import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { assertSourcesUnchanged, runProjectCommand } from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import { applyViteEdit, VITE_VUE_FIXTURES, type ViteCombination } from "../vite-five-case/plan.ts";
import type { ViteProject, ViteToolchain } from "../vite-five-case/project.ts";
import { capture, installPackage, PLAIN, portable, withoutStack } from "../vite-five-case/run.ts";
import {
  MUSEA_SCOPES,
  museaExpectation,
  type MuseaBuild,
  type MuseaMalformed,
  type MuseaObservation,
  type MuseaRepaired,
} from "./expected.ts";
import type { MuseaPreview } from "./page.ts";
import { integrationCombinations, museaCombinations, type MuseaPart } from "./plan.ts";
import { writeMuseaProject } from "./project.ts";
import type { MuseaSession } from "./session.ts";

const module = (name: string) => path.join(import.meta.dirname, name);
const read = <Value>(file: string) => JSON.parse(readFileSync(file, "utf8")) as Value;

interface Manifest {
  arts: { metadata: { title: string }; variants: { name: string }[] }[];
  previews: Record<string, Record<string, string>>;
}

/** The project's own modules in bundle order, without the machine's query strings. */
const owned = (project: ViteProject, ids: string[]) =>
  ids.flatMap((id) => {
    const name = id.replaceAll("\\", "/");
    const virtual = /^\0musea-(art|variant):(.*?)(?:\?musea-virtual)?$/u.exec(name);
    if (virtual) return [`${virtual[1]}:${decodeURIComponent(virtual[2]!)}`];
    return name.startsWith(project.workspace.replaceAll("\\", "/")) && !name.includes("?")
      ? [name]
      : [];
  });

/** One `vite build` of the static gallery, then each of its preview pages in a DOM. */
async function build(project: ViteProject, runtime: string, token: string): Promise<MuseaBuild> {
  const report = path.join(project.workspace, "report.jsonl");
  // `vize musea --build` runs Vite with this same switch.
  const { status, signal, stdout, stderr } = await runProjectCommand(
    [path.join(project.root, "node_modules/vite/bin/vite.js"), "build"],
    project.root,
    { ...PLAIN, VIZE_MUSEA_STATIC_BUILD: "1", V1_MUSEA_REPORT: report },
  );
  assert.equal(signal, null);
  assert.ok(existsSync(report), stdout + stderr);
  const [seen, ...more] = readFileSync(report, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as { token: string; error?: string; modules?: string[] });
  assert.deepEqual(more, [], "one bundle, one outcome");
  assert.equal(seen!.token, token, "the gallery was built with the image under test");
  if (seen!.error !== undefined)
    return portable(project, { status: status!, output: null, error: withoutStack(seen!.error) });
  const dist = path.join(project.root, "dist");
  const manifest = read<Manifest>(path.join(dist, "__musea__/api/static.json"));
  const previews: NonNullable<MuseaBuild["output"]>["previews"] = [];
  for (const [art, variants] of Object.entries(manifest.previews))
    for (const [variant, url] of Object.entries(variants)) {
      const page = path.join(project.workspace, `page-${previews.length}.json`);
      const run = await runProjectCommand(
        [module("page.ts"), runtime, dist, url, page],
        project.root,
      );
      assert.deepEqual(run, { status: 0, signal: null, stdout: "", stderr: "" });
      previews.push({ art, variant, ...read<MuseaPreview>(page) });
    }
  return portable(
    project,
    {
      status: status!,
      output: {
        arts: manifest.arts.map((art) => ({
          title: art.metadata.title,
          variants: art.variants.map(({ name }) => name),
        })),
        previews,
        modules: owned(project, seen!.modules!),
      },
      error: null,
    },
    MUSEA_SCOPES,
  );
}

/** Vite stamps what it reloads, for the browser's cache. */
const served = (code: string | null) => code?.replaceAll(/([?&])t=\d+&/gu, "$1");

async function session(
  project: ViteProject,
  malformed: string,
): Promise<{ malformed: MuseaMalformed; repaired: MuseaRepaired }> {
  const broken = path.join(project.workspace, "malformed.vue");
  const output = path.join(project.workspace, "session.json");
  writeFileSync(broken, malformed);
  const run = await runProjectCommand(
    [module("session.ts"), project.root, project.probe, broken, output],
    project.root,
    PLAIN,
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const { positive, malformed: refused, repaired } = read<MuseaSession>(output);
  assert.equal(positive.module.status, 200);
  const { module: failed, ...heard } = refused;
  const same = (code: string | null) => served(code) === served(positive.module.code);
  return portable(project, {
    malformed: { ...heard, status: failed.status, error: failed.error, kept: same(failed.code) },
    repaired: {
      message: repaired.message,
      arts: repaired.arts,
      status: repaired.module.status,
      restored: same(repaired.module.code),
    },
  });
}

async function observe(
  combination: ViteCombination,
  part: MuseaPart,
  toolchain: ViteToolchain,
  token: string,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<MuseaObservation> {
  const expected = museaExpectation(combination, part);
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const row = (name: string) =>
        expected.cases
          .find((item) => item.case === name)!
          .rows.find((item) => item.topology === topology)!;
      const project = (name: string) =>
        writeMuseaProject(
          path.join(directory, combination.id, topology, name),
          toolchain,
          combination,
          topology,
          name === "boundary",
          part,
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
        const observed = await session(target, malformed);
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

/** The packages of the checkout that every gallery gets. */
const PACKAGES = {
  "@vizejs/vite-plugin": "npm/builder/vite",
  "@vizejs/vite-plugin-musea": "npm/builder/vite-musea",
};

/** argv: <checkout> <installed workspace> <output> [platform package] [combination] */
export async function runMuseaWorker(part: MuseaPart): Promise<void> {
  const [checkout, workspace, output, platformPackage, only] = process.argv.slice(2);
  assert.ok(checkout && workspace && output);
  const nuxt = part === "nuxt";
  const combinations = (nuxt ? integrationCombinations : museaCombinations)(buildV1SupportMatrix());
  const packages = {
    ...PACKAGES,
    ...(nuxt ? { "@vizejs/musea-nuxt": "npm/framework/musea-nuxt" } : {}),
  };
  const toolchains = new Map(
    [...new Set(combinations.map(({ vue }) => vue))].map((vue) => {
      const runtime = path.join(workspace, VITE_VUE_FIXTURES[vue]!);
      for (const [name, directory] of Object.entries(packages))
        installPackage(path.join(checkout, directory), name, runtime);
      return [
        vue,
        { runtime, plugin: path.join(runtime, "node_modules/@vizejs/vite-plugin-musea") },
      ];
    }),
  );
  await capture(
    nuxt ? "musea-nuxt" : "musea",
    output,
    toolchains.values(),
    platformPackage,
    (token, directory, slot) =>
      Promise.all(
        combinations
          .filter(({ id }) => !only || id === only)
          .map((combination) =>
            observe(combination, part, toolchains.get(combination.vue)!, token, directory, slot),
          ),
      ),
  );
}

if (isEntrypoint(import.meta.url)) await runMuseaWorker("vite-gallery");
