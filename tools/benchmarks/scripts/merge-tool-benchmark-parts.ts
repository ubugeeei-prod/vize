#!/usr/bin/env node
/**
 * Merge the type-check job's snapshot into the other workloads' snapshot.
 * Both jobs build the same commit on the same runner type; anything that
 * would make the halves incomparable fails the merge instead of publishing.
 * Type-check jobs at smaller project sizes join as `typecheckScaling`, so
 * the pages can show how each checker's time grows with the project.
 *
 *   node merge-tool-benchmark-parts.ts --tools a.json --typecheck b.json \
 *     [--scale c.json ...] --json out.json --out summary.md \
 *     --doc performance-blacksmith.md
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { renderDocument, renderMarkdown } from "./compare-tools.mjs";
import { DEFAULT_TASKS } from "./compare-tools-metadata.mjs";

type Snapshot = {
  commit: { sha: string; runUrl: string };
  runner: { label: string; cpuCount: number; arch: string; platform: string };
  versions: Record<string, unknown>;
  settings: { runs: number; warmups: number; tasks: string[]; nodeOptions?: string | null };
  input: Record<string, unknown> & { fileCount: number; checkFileCount: number };
  commands: Record<string, string>;
  fairness: string[];
  generatedAt: string;
  surfaces: Array<{ id: string; files: number }>;
  typecheckScaling?: Array<Record<string, unknown> & { files: number }>;
};

const TYPECHECK_SURFACES = new Set(["check"]);

function same(label: string, a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(
      `tool benchmark merge: ${label} differs: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
    );
}

function sameRun(tools: Snapshot, part: Snapshot, name: string) {
  same(`${name} commit`, tools.commit, part.commit);
  same(`${name} runner`, tools.runner, part.runner);
  same(`${name} versions`, tools.versions, part.versions);
  same(`${name} runs`, tools.settings.runs, part.settings.runs);
  same(`${name} warmups`, tools.settings.warmups, part.settings.warmups);
  same(
    `${name} tasks`,
    part.surfaces.map((surface) => surface.id),
    ["check"],
  );
}

export function mergeToolBenchmarkParts(
  tools: Snapshot,
  typecheck: Snapshot,
  scales: Snapshot[] = [],
): Snapshot {
  sameRun(tools, typecheck, "type-check job");
  scales.forEach((part, index) => sameRun(tools, part, `type-check scale job ${index + 1}`));
  if (tools.surfaces.some((surface) => TYPECHECK_SURFACES.has(surface.id)))
    throw new Error("tool benchmark merge: the workload job also measured the type-check surface");
  const check = typecheck.surfaces[0]!;
  const tasks = DEFAULT_TASKS.filter(
    (task: string) => tools.settings.tasks.includes(task) || task === "check",
  );
  const order = (id: string) => {
    const task = id.startsWith("large-") ? "large" : id.startsWith("vite-dev-") ? "vite-dev" : id;
    return tasks.indexOf(task);
  };
  const surfaces = [...tools.surfaces, check].sort((a, b) => order(a.id) - order(b.id));
  const nodeOptions = typecheck.settings.nodeOptions ?? null;
  const points = [...scales, typecheck]
    .map((part) => part.surfaces[0]!)
    .sort((a, b) => a.files - b.files);
  points.forEach((point, index) => {
    if (index > 0 && point.files === points[index - 1]!.files)
      throw new Error(`tool benchmark merge: two type-check jobs measured ${point.files} SFCs`);
  });
  return {
    ...tools,
    input: {
      ...tools.input,
      checkFileCount: check.files,
      typecheckCorpusFileCount: typecheck.input.fileCount,
    },
    settings: { ...tools.settings, tasks, typecheckNodeOptions: nodeOptions },
    commands: {
      ...tools.commands,
      workflowDispatch: tools.commands.workflowDispatch.replace(
        /-f check_file_count=\d+/u,
        `-f check_file_count=${check.files}`,
      ),
    },
    fairness: [
      ...tools.fairness,
      `The type check ran in its own job on the same runner type and commit, over ${check.files.toLocaleString("en-US")} SFCs selected from a ${typecheck.input.fileCount.toLocaleString("en-US")}-file generated corpus${nodeOptions ? `; every Node process in that job ran with \`NODE_OPTIONS=${nodeOptions}\`, because vue-tsc exhausts Node's default heap at this size` : ""}.`,
      ...(scales.length
        ? [
            `The same type check also ran at ${points
              .slice(0, -1)
              .map((point) => point.files.toLocaleString("en-US"))
              .join(
                ", ",
              )} SFCs, each in its own job on the same runner type and commit, with the same lanes, settings and corpus templates.`,
          ]
        : []),
    ],
    surfaces,
    ...(scales.length ? { typecheckScaling: points } : {}),
  } as Snapshot;
}

async function main() {
  const { values } = parseArgs({
    options: {
      tools: { type: "string" },
      typecheck: { type: "string" },
      scale: { type: "string", multiple: true },
      json: { type: "string" },
      out: { type: "string" },
      doc: { type: "string" },
    },
  });
  if (!values.tools || !values.typecheck || !values.json)
    throw new Error(
      "usage: --tools <json> --typecheck <json> [--scale <json> ...] --json <out> [--out md] [--doc md]",
    );
  const read = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8")) as Snapshot;
  const merged = mergeToolBenchmarkParts(
    read(values.tools),
    read(values.typecheck),
    (values.scale ?? []).map(read),
  );
  writeFileSync(resolve(values.json), `${JSON.stringify(merged, null, 2)}\n`);
  if (values.out) writeFileSync(resolve(values.out), renderMarkdown(merged));
  if (values.doc) writeFileSync(resolve(values.doc), renderDocument(merged));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
