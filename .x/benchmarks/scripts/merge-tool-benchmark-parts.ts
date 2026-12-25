#!/usr/bin/env node
/**
 * Merge the type-check job's snapshot into the other workloads' snapshot.
 * Both jobs build the same commit on the same runner type; anything that
 * would make the halves incomparable fails the merge instead of publishing.
 *
 *   node merge-tool-benchmark-parts.ts --tools a.json --typecheck b.json \
 *     --json out.json --out summary.md --doc performance-blacksmith.md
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
};

const TYPECHECK_SURFACES = new Set(["check"]);

function same(label: string, a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(
      `tool benchmark merge: ${label} differs: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
    );
}

export function mergeToolBenchmarkParts(tools: Snapshot, typecheck: Snapshot): Snapshot {
  same("commit", tools.commit, typecheck.commit);
  same("runner", tools.runner, typecheck.runner);
  same("versions", tools.versions, typecheck.versions);
  same("runs", tools.settings.runs, typecheck.settings.runs);
  same("warmups", tools.settings.warmups, typecheck.settings.warmups);
  same(
    "type-check job tasks",
    typecheck.surfaces.map((surface) => surface.id),
    ["check"],
  );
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
    ],
    surfaces,
  } as Snapshot;
}

async function main() {
  const { values } = parseArgs({
    options: {
      tools: { type: "string" },
      typecheck: { type: "string" },
      json: { type: "string" },
      out: { type: "string" },
      doc: { type: "string" },
    },
  });
  if (!values.tools || !values.typecheck || !values.json)
    throw new Error("usage: --tools <json> --typecheck <json> --json <out> [--out md] [--doc md]");
  const read = (path: string) => JSON.parse(readFileSync(resolve(path), "utf8")) as Snapshot;
  const merged = mergeToolBenchmarkParts(read(values.tools), read(values.typecheck));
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
