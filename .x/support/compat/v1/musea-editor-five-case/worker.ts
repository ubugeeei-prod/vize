import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { ART_MISTAKES, integrationCombinations, museaSources } from "../musea-five-case/plan.ts";
import { writeMuseaProject } from "../musea-five-case/project.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import { VITE_VUE_FIXTURES, type ViteCombination, type ViteEdit } from "../vite-five-case/plan.ts";
import type { ViteToolchain } from "../vite-five-case/project.ts";
import { capture, installPackage } from "../vite-five-case/run.ts";
import { editorExpectation, type EditorObservation, type ParsedArt } from "./expected.ts";
import { type EditorLook, lookThroughEditor } from "./look.ts";

interface Native {
  parseArt(
    source: string,
    options: { filename: string },
  ): {
    metadata: { title: string; component: string; category: string; tags: string[] };
    variants: { name: string; template: string; isDefault: boolean }[];
  };
}

/** Musea's parser in the image under test, on the text that VS Code shows. */
function parse(native: Native, source: string, filename: string): ParsedArt {
  try {
    const { metadata, variants } = native.parseArt(source, { filename });
    const { title, component, category, tags } = metadata;
    return {
      title,
      component,
      category,
      tags,
      variants: variants.map(({ name, template, isDefault }) => ({ name, template, isDefault })),
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/** One window opens the art file of every layout, and edits and saves the live ones. */
async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  extension: string,
  directory: string,
): Promise<EditorObservation> {
  const expected = editorExpectation(combination);
  const native = createRequire(path.join(toolchain.plugin, "package.json"))(
    "@vizejs/native",
  ) as Native;
  const files: { file: string; edits: ViteEdit[] }[] = [];
  const read: ((looks: EditorLook[], status: number) => void)[] = [];
  for (const topology of V1_TOPOLOGIES) {
    const sources = museaSources(combination, topology, ART_MISTAKES);
    const row = (name: string) =>
      expected.cases
        .find((item) => item.case === name)!
        .rows.find((item) => item.topology === topology)!;
    const open = (
      name: string,
      source: string,
      edits: ViteEdit[],
      cases: readonly [look: number, name: string][],
    ) => {
      const { probe } = writeMuseaProject(
        path.join(directory, topology, name),
        toolchain,
        combination,
        topology,
        name === "boundary",
      );
      writeFileSync(probe, source);
      files.push({ file: probe, edits });
      read.push((looks, status) => {
        assert.equal(looks.length, edits.length + 1);
        for (const [index, item] of cases) {
          const { text, language, diagnostics, tokens } = looks[index]!;
          assert.equal(text, row(item).source);
          const parsed = parse(native, text, probe);
          row(item).observed = { status, language, diagnostics, tokens, parsed };
        }
        // What the last look shows is on disk, byte for byte.
        assert.equal(readFileSync(probe, "utf8"), looks.at(-1)!.text);
      });
    };
    open("positive", sources.positive, [], [[0, "positive"]]);
    open("negative", sources.negative, [], [[0, "negative"]]);
    open("boundary", sources.boundary, [], [[0, "boundary"]]);
    open(
      "live",
      sources.positive,
      [sources.malformedEdit, sources.repairEdit],
      [
        [1, "malformed-edit"],
        [2, "repair"],
      ],
    );
  }
  const { status, looks } = await lookThroughEditor(extension, directory, files);
  assert.equal(looks.length, files.length);
  for (const [index, take] of read.entries()) take(looks[index]!, status);
  return expected;
}

/** argv: <checkout> <installed workspace> <output> [platform package] */
async function main(): Promise<void> {
  const [checkout, workspace, output, platformPackage] = process.argv.slice(2);
  assert.ok(checkout && workspace && output);
  const [combination, ...more] = integrationCombinations(buildV1SupportMatrix());
  assert.ok(combination);
  assert.deepEqual(more, [], "one window shows one Vue");
  const runtime = path.join(workspace, VITE_VUE_FIXTURES[combination.vue]!);
  installPackage(path.join(checkout, "builders/vite"), "@vizejs/vite-plugin", runtime);
  const plugin = installPackage(
    path.join(checkout, "gallery/adapters/vite-plugin"),
    "@vizejs/vite-plugin-musea",
    runtime,
  );
  const toolchain = { runtime, plugin };
  const extension = path.join(checkout, "gallery/adapters/vscode-art");
  await capture("musea-editor", output, [toolchain], platformPackage, async (_token, directory) => [
    await observe(combination, toolchain, extension, directory),
  ]);
}

if (isEntrypoint(import.meta.url)) await main();
