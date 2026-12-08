import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mergeToolBenchmarkParts } from "../../tools/benchmarks/scripts/merge-tool-benchmark-parts.ts";
import { validatePublishedSnapshot } from "../../tools/benchmarks/scripts/published-snapshot-validation.mjs";

const snapshot = JSON.parse(
  readFileSync(
    new URL("../../tools/benchmarks/results/tool-benchmark-latest.json", import.meta.url),
    "utf8",
  ),
);

function split() {
  const tools = structuredClone(snapshot);
  tools.surfaces = tools.surfaces.filter((surface: { id: string }) => surface.id !== "check");
  tools.settings.tasks = tools.settings.tasks.filter((task: string) => task !== "check");
  const typecheck = structuredClone(snapshot);
  typecheck.surfaces = typecheck.surfaces.filter(
    (surface: { id: string }) => surface.id === "check",
  );
  typecheck.settings.tasks = ["check"];
  typecheck.settings.nodeOptions = "--max-old-space-size=65536";
  typecheck.input.fileCount = 16666;
  return { tools, typecheck };
}

test("the type-check job's surface rejoins the snapshot in measurement order", () => {
  const { tools, typecheck } = split();
  const merged = mergeToolBenchmarkParts(tools, typecheck);
  assert.deepEqual(
    merged.surfaces.map((surface) => surface.id),
    snapshot.surfaces.map((surface: { id: string }) => surface.id),
  );
  assert.equal(merged.input.checkFileCount, typecheck.surfaces[0].files);
  assert.equal(merged.input.typecheckCorpusFileCount, 16666);
  assert.match(merged.fairness.at(-1)!, /NODE_OPTIONS=--max-old-space-size=65536/u);
  validatePublishedSnapshot(merged);
});

test("halves from different commits, runners, versions or samples never merge", () => {
  const mutations: Array<(part: ReturnType<typeof split>["typecheck"]) => void> = [
    (part) => (part.commit.sha = "0".repeat(40)),
    (part) => (part.runner.cpuCount += 1),
    (part) => (part.versions.vize = "other"),
    (part) => (part.settings.runs += 1),
  ];
  for (const mutate of mutations) {
    const { tools, typecheck } = split();
    mutate(typecheck);
    assert.throws(() => mergeToolBenchmarkParts(tools, typecheck), /differs/u);
  }
  const { tools, typecheck } = split();
  assert.throws(
    () => mergeToolBenchmarkParts(snapshot, typecheck),
    /also measured the type-check surface/u,
  );
  typecheck.surfaces.push(tools.surfaces[0]);
  assert.throws(() => mergeToolBenchmarkParts(tools, typecheck), /type-check job tasks/u);
});
