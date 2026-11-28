import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import * as historical from "./plan.ts";
import {
  bareNativeNames,
  coordinates,
  historicalCoverage,
  inputKey,
  inputs,
  invalidHistoricalLanes,
  lanes,
  sfcSlotNames,
} from "./plan-v2.ts";
import { historicalFiles, retainHistoricalCoverage, verifyHistoricalFiles } from "./coverage-v2.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const sha = (bytes: string) => createHash("sha256").update(bytes).digest("hex");

await test("v1 full source remains byte-frozen and a changed source cannot be called historical", () => {
  verifyHistoricalFiles(root);
  const temp = mkdtempSync(join(tmpdir(), "patina-history-source-"));
  try {
    for (const entry of historicalFiles) {
      const file = join(temp, entry.file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, readFileSync(join(root, entry.file)));
    }
    verifyHistoricalFiles(temp);
    writeFileSync(join(temp, historicalFiles[0].file), "changed plan");
    assert.throws(() => verifyHistoricalFiles(temp), /historical source changed/u);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

await test("v2 keeps every original rule and all65 valid coordinates with95 positive coordinates", () => {
  assert.equal(historical.coordinates.length, 75);
  assert.equal(coordinates.length, 95);
  assert.equal(lanes.length, 19);
  assert.equal(invalidHistoricalLanes.length, 2);
  assert.equal(bareNativeNames.length, 13);
  assert.equal(sfcSlotNames.length, 2);
  assert.deepEqual(
    [...bareNativeNames, ...sfcSlotNames].sort(),
    [...historical.oldNativeNames].sort(),
  );
  assert.equal(new Set([...bareNativeNames, ...sfcSlotNames]).size, 15);
  const coverage = historicalCoverage();
  assert.equal(coverage.length, 75);
  assert.equal(coverage.filter((row) => row.positive_coordinate).length, 65);
  for (const row of coverage) {
    if (row.positive_coordinate) {
      const retained = coordinates.find(
        (item) => `${item.lane.id}-${item.phase}-${item.count}` === row.positive_coordinate,
      );
      assert.ok(retained);
      assert.deepEqual(retained.lane, row.original.lane);
    } else {
      assert.equal(row.status, "invalid-historical-capability-premise");
      assert.ok(row.refusal_control);
      for (const target of row.original_inputs_retained_at)
        assert.ok(
          coordinates.some((item) => `${item.lane.id}-${item.phase}-${item.count}` === target),
        );
      for (const target of row.original_sfc_coordinates ?? [])
        assert.ok(
          coordinates.some((item) => `${item.lane.id}-${item.phase}-${item.count}` === target),
        );
    }
  }
});

await test("every original corpus keeps its full filename/source bytes; new SFC inputs own real SFCs", () => {
  for (const { lane, count } of historical.coordinates) {
    const matching = lanes.find((item) => item.id === lane.id);
    const retained = matching?.base ?? lanes.find((item) => item.id === "old13-native")!.base;
    assert.equal(inputKey(retained), historical.inputKey(lane.base));
    assert.equal(sha(inputs(retained, count)), sha(historical.inputs(lane.base, count)));
  }
  for (const lane of lanes.filter((item) => item.base.family === "sfc-slots")) {
    const rows = inputs(lane.base, 20_000)
      .trimEnd()
      .split("\n")
      .map((row) => JSON.parse(row));
    assert.equal(rows.length, 20_000);
    assert.equal(new Set(rows.map((row) => row.filename)).size, 20_000);
    for (const row of rows) {
      assert.match(row.source, /^<template><div slot="header" slot-scope="props">/u);
      assert.match(row.source, /<\/template>$/u);
      assert.doesNotMatch(row.source, /<script/u);
    }
  }
  assert.throws(() => inputs({ side: "base", family: "sfc-slots", route: "native" }, 1));
  assert.throws(() => inputs({ side: "base", family: "old-bare", route: "native-sfc" }, 1));
});

await test("coverage refuses a dropped or modified original corpus before any measurements", async () => {
  const temp = mkdtempSync(join(tmpdir(), "patina-history-corpus-"));
  try {
    const sources = { base: "source-base", head: "source-head" };
    await assert.rejects(
      retainHistoricalCoverage(temp, new Map(), sources),
      /original input corpus dropped/u,
    );
    const files = new Map<string, string>();
    const first = historical.coordinates[0]!;
    const key = `${historical.inputKey(first.lane.base)}-${first.count}`;
    const file = join(temp, "changed.jsonl");
    writeFileSync(file, "{}\n");
    files.set(key, file);
    await assert.rejects(
      retainHistoricalCoverage(temp, files, sources),
      /original input bytes changed/u,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
