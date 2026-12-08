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

function scaled(typecheck: ReturnType<typeof split>["typecheck"], files: number, factor: number) {
  const part = structuredClone(typecheck);
  const surface = part.surfaces[0];
  surface.files = files;
  for (const variant of surface.variants) {
    // Samples keep three decimals, as recorded, so the median stays exact.
    variant.runs = variant.runs.map((ms: number) => Number((ms * factor).toFixed(3)));
    variant.medianMs = [...variant.runs].sort((a: number, b: number) => a - b)[
      Math.floor(variant.runs.length / 2)
    ];
  }
  return part;
}

test("smaller type-check sizes join as one scaling series, smallest first", () => {
  const { tools, typecheck } = split();
  const full = typecheck.surfaces[0].files;
  const merged = mergeToolBenchmarkParts(tools, typecheck, [
    scaled(typecheck, 2500, 0.2),
    scaled(typecheck, 500, 0.05),
  ]);
  const points = merged.typecheckScaling!;
  assert.deepEqual(
    points.map((point) => point.files),
    [500, 2500, full],
  );
  assert.match(merged.fairness.at(-1)!, /also ran at 500, 2,500 SFCs/u);
  validatePublishedSnapshot(merged);
  const broken = structuredClone(merged);
  broken.typecheckScaling!.reverse();
  assert.throws(() => validatePublishedSnapshot(broken), /type-check scaling/u);

  const other = scaled(typecheck, 500, 0.05);
  other.commit.sha = "0".repeat(40);
  assert.throws(() => mergeToolBenchmarkParts(tools, typecheck, [other]), /scale job 1 commit/u);
  assert.throws(
    () =>
      mergeToolBenchmarkParts(tools, typecheck, [
        scaled(typecheck, 500, 1),
        scaled(typecheck, 500, 1),
      ]),
    /two type-check jobs measured 500 SFCs/u,
  );
  assert.equal(mergeToolBenchmarkParts(tools, typecheck).typecheckScaling, undefined);
});
