import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  coordinates,
  counts,
  inputKey,
  inputs,
  lanes,
  oldNativeNames,
  sampleCount,
  tripletOrder,
  validatePacketCounts,
} from "./plan.ts";
import { packetInventory } from "./observe.ts";
import { comparison } from "./report.ts";
import { exactSha } from "./shared.ts";

await test("the fixed matrix retains every cold, warm, large-batch and old-native coordinate", () => {
  assert.equal(lanes.length, 15);
  assert.equal(coordinates.length, 75);
  assert.equal(oldNativeNames.length, 15);
  assert.equal(new Set(oldNativeNames).size, 15);
  assert.deepEqual(counts, [1, 1_000, 5_000, 20_000]);
  assert.equal(sampleCount, 5);
  for (const lane of lanes) {
    const rows = coordinates.filter((row) => row.lane.id === lane.id);
    assert.deepEqual(
      rows.map((row) => `${row.phase}:${row.count}`),
      ["cold:1", "warm:1", "warm:1000", "warm:5000", "warm:20000"],
    );
    assert.equal(lane.base.side, "base");
    assert.equal(lane.head.side, "head");
    assert.equal(inputKey(lane.base), inputKey(lane.head));
    assert.equal(inputs(lane.base, 1), inputs(lane.head, 1));
  }
  assert.ok(
    lanes.some((lane) => lane.base.family === "old-native" && lane.base.route === "native"),
  );
  assert.ok(
    lanes.some(
      (lane) =>
        lane.base.family === "configured" &&
        lane.base.route === "template" &&
        lane.head.route === "native",
    ),
  );
});

await test("every triplet retains both baseline identities and the changed arm", () => {
  for (let index = 0; index < sampleCount; index++)
    assert.deepEqual([...tripletOrder(index)].sort(), ["base1", "base2", "head"]);
  assert.notDeepEqual(tripletOrder(0), tripletOrder(1));
  assert.notDeepEqual(tripletOrder(1), tripletOrder(2));
});

await test("the 20k inventory retains unique authored filenames and identical source bytes for both arms", () => {
  const lane = lanes.find((lane) => lane.id === "configured-native")!;
  const base = inputs(lane.base, 20_000),
    head = inputs(lane.head, 20_000);
  assert.equal(base, head);
  const rows = base
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, 20_000);
  assert.equal(new Set(rows.map((row) => row.filename)).size, 20_000);
  assert.match(rows[0].source, /雪😀/u);
  assert.match(rows.at(-1).filename, /Case19999\.vue$/u);
  assert.throws(() => inputs(lane.base, 0));
  assert.throws(() => inputs(lane.base, 999));
});

const debug =
  'LintResult { filename: "Case.vue", diagnostics: [LintDiagnostic { rule_name: "test/actual", severity: Warning, message: "full", start: 5, end: 11, help: None, labels: [], fix: None }], error_count: 0, warning_count: 1 }';
await test("complete packets retain labels/fixes/ranges and reject projections or parser refusals", async () => {
  const root = mkdtempSync(join(os.tmpdir(), "patina-observer-packets-"));
  try {
    const packet = (name: string, value: string) => {
      const file = join(root, name);
      writeFileSync(
        file,
        `${JSON.stringify({ packet: value, errors: 0, warnings: 1, findings: 1 })}\n`,
      );
      return file;
    };
    const original = await packetInventory(packet("original", debug));
    for (const [index, mutated] of [
      debug.replace("labels: []", 'labels: ["foreign"]'),
      debug.replace("fix: None", 'fix: Some("edit")'),
      debug.replace("start: 5", "start: 6"),
    ].entries())
      assert.notEqual(
        (await packetInventory(packet(`changed-${index}`, mutated))).sha256,
        original.sha256,
      );
    await assert.rejects(packetInventory(packet("projection", 'LintResult { message: "only" }')));
    await assert.rejects(
      packetInventory(packet("missing-labels", debug.replace("labels: [], ", ""))),
    );
    await assert.rejects(
      packetInventory(packet("parser", debug.replace("test/actual", "parser/tsrx"))),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("missing file work, changed counts and unavailable time cannot become a fast observation", () => {
  const expected = { files: 1_000, findings: 4_000, errors: 0, warnings: 4_000 };
  const actual = { ...expected, elapsed_ns: "123456" };
  validatePacketCounts(actual, expected);
  for (const key of ["files", "findings", "errors", "warnings"] as const)
    assert.throws(() => validatePacketCounts({ ...actual, [key]: expected[key] + 1 }, expected));
  assert.throws(() => validatePacketCounts({ ...actual, elapsed_ns: "0" }, expected));
  assert.throws(() => exactSha("main"));
  assert.throws(() => exactSha("1234567"));
});

await test("A/A raw spread remains visible and invalid samples do not rank", () => {
  const triplets = [
    { base1: 100, head: 90, base2: 101 },
    { base1: 100, head: 90, base2: 99 },
    { base1: 100, head: 90, base2: 102 },
    { base1: 100, head: 90, base2: 98 },
    { base1: 100, head: 90, base2: 100 },
  ];
  const result = comparison(triplets, (value) => value);
  assert.equal(result.base, 100);
  assert.equal(result.head, 90);
  assert.ok(Math.abs(result.aa_median_spread_percent - 1) < 1e-10);
  assert.throws(() => comparison([{ base1: 0, head: 1, base2: 1 }], (value) => value));
});
