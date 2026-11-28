import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { PAIRS, schedule, SPEC } from "./design.ts";
import type { Variant } from "./design.ts";
import { normalizedReport, parseDarwinTime } from "./invariants.ts";
import type { ProcessPacket } from "./model.ts";
import { commandFor, configFor, validateSequence } from "./packets.ts";
import type { PacketPlan } from "./packets.ts";
import type { Observation } from "./statistics.ts";

const plan: PacketPlan = {
  packages: { A: "/frozen/A/npm/linter/oxlint", B: "/frozen/B/npm/linter/oxlint" },
  corpus: "/evidence/corpus",
};
const stdout = JSON.stringify({
  diagnostics: [],
  number_of_files: 1000,
  number_of_rules: 98,
  threads_count: 1,
  start_time: 2,
});
const expectedReport = normalizedReport(stdout);
const stderr = " 2.00 real 1.75 user 0.25 sys\n 134217728 maximum resident set size\n";

function packet(
  id: string,
  variant: Variant,
  phase: "warmup" | "measured",
  predecessorVariant: Variant | null,
  observation: Observation | null,
  pid: number,
): ProcessPacket {
  return {
    id,
    variant,
    phase,
    predecessorVariant,
    command: commandFor(plan, variant, phase),
    cwd: plan.corpus,
    config: configFor(plan, variant),
    status: 0,
    signal: null,
    error: null,
    stdout,
    stderr,
    nativeRaw:
      JSON.stringify({ pid, calls: 1000, files: 1000, rules: [JSON.stringify(SPEC.input.rules)] }) +
      "\n",
    resources: parseDarwinTime(stderr),
    observation,
  };
}

function cohort(): ProcessPacket[] {
  const records: ProcessPacket[] = [];
  for (const [index, variant] of SPEC.warmups.entries()) {
    records.push(
      packet(
        `warmup-${index}`,
        variant,
        "warmup",
        records.at(-1)?.variant ?? null,
        null,
        1000 + records.length,
      ),
    );
  }
  for (const block of schedule()) {
    for (const [pairPosition, condition] of block.conditions.entries()) {
      for (const processPosition of [0, 1] as const) {
        const variant = PAIRS[condition][processPosition];
        records.push(
          packet(
            `c${block.cycle}-r${block.row}-p${pairPosition}-s${processPosition}`,
            variant,
            "measured",
            records.at(-1)?.variant ?? null,
            {
              cycle: block.cycle,
              row: block.row,
              pairPosition,
              processPosition,
              condition,
              variant,
              cpuSeconds: 2,
              wallSeconds: 2,
              maxRssBytes: 134217728,
            },
            1000 + records.length,
          ),
        );
      }
    }
  }
  return records;
}

function changed(index: number, update: Partial<ProcessPacket>): ProcessPacket[] {
  const records = cohort();
  const original = records[index];
  assert.ok(original);
  records[index] = { ...original, ...update };
  return records;
}

test("source commands and configs retain the exact fixed runtime, plugin and corpus arguments", () => {
  assert.deepEqual(commandFor(plan, "A", "preflight"), [
    process.execPath,
    path.join(plan.packages.A, "dist/cli.mjs"),
    "-f",
    "json",
    "--threads",
    "1",
    "jsx-1000",
  ]);
  assert.deepEqual(commandFor(plan, "B", "measured"), [
    "/usr/bin/time",
    "-l",
    process.execPath,
    path.join(plan.packages.B, "dist/cli.mjs"),
    "-f",
    "json",
    "--threads",
    "1",
    "jsx-1000",
  ]);
  assert.deepEqual(JSON.parse(configFor(plan, "B")) as unknown, {
    jsPlugins: [path.join(plan.packages.B, "dist/index.mjs")],
    settings: { vize: { preset: "incremental" } },
    rules: { "vize/a11y/alt-text": "warn", "vize/vue/no-multi-spaces": "warn" },
  });
});

test("exactly eight distinct warmups precede 256 source-bound chronological measurements", () => {
  const records = cohort();
  const observations = validateSequence(plan, records, expectedReport);
  assert.equal(records.length, 264);
  assert.equal(observations.length, 256);
  assert.equal(new Set(records.map((record) => record.id)).size, 264);
  assert.equal(observations[0]?.cycle, 0);
  assert.equal(observations.at(-1)?.cycle, 7);
  assert.equal(records[8]?.predecessorVariant, "B");
});

test("missing, duplicated or renamed warmups cannot satisfy invocation counts", () => {
  const records = cohort();
  const first = records[0];
  assert.ok(first);
  const duplicated = [...records];
  duplicated[3] = first; // Both are A, so the source-label schedule alone would accept this.
  for (const invalid of [
    records.slice(1),
    [...records, first],
    duplicated,
    changed(3, { id: "warmup-unknown" }),
  ]) {
    assert.throws(() => validateSequence(plan, invalid, expectedReport));
  }
});

test("recorded B work cannot execute A or alter config, cwd, runtime flags or predecessor", () => {
  const B = 1; // warmup-1 is B and follows A.
  for (const invalid of [
    changed(B, { command: commandFor(plan, "A", "warmup") }),
    changed(B, { config: configFor(plan, "A") }),
    changed(B, { cwd: "/other/corpus" }),
    changed(B, { predecessorVariant: "B" }),
    changed(0, { predecessorVariant: "A" }),
    changed(8, { predecessorVariant: null }),
    changed(B, {
      command: [
        "/usr/bin/time",
        "-l",
        process.execPath,
        "--expose-gc",
        ...commandFor(plan, "B", "warmup").slice(3),
      ],
    }),
  ])
    assert.throws(() => validateSequence(plan, invalid, expectedReport));
});

test("status, source labels, full reports and original resource/native packets must agree", () => {
  const firstMeasured = cohort()[8];
  assert.ok(firstMeasured?.observation && firstMeasured.resources);
  for (const invalid of [
    changed(8, { status: 1 }),
    changed(8, { signal: "SIGKILL" }),
    changed(8, { error: "timeout" }),
    changed(8, { variant: "B" }),
    changed(8, {
      stdout: JSON.stringify({
        ...(JSON.parse(stdout) as Record<string, unknown>),
        invented: true,
      }),
    }),
    changed(8, {
      nativeRaw: JSON.stringify({
        pid: 10,
        calls: 999,
        files: 999,
        rules: [JSON.stringify(SPEC.input.rules)],
      }),
    }),
    changed(8, { resources: { ...firstMeasured.resources, cpuSeconds: 3 } }),
    changed(8, { observation: { ...firstMeasured.observation, cpuSeconds: 3 } }),
    changed(8, { observation: { ...firstMeasured.observation, processPosition: 1 } }),
    changed(8, { observation: null }),
    changed(0, { observation: firstMeasured.observation }),
    changed(8, { phase: "warmup" }),
  ])
    assert.throws(() => validateSequence(plan, invalid, expectedReport));
});
