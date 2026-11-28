import assert from "node:assert/strict";
import path from "node:path";
import { PAIRS, schedule, SPEC } from "./design.ts";
import type { Variant } from "./design.ts";
import { nativeCounters, normalizedReport, parseDarwinTime } from "./invariants.ts";
import type { Plan, ProcessPacket } from "./model.ts";
import { validateObservations } from "./statistics.ts";
import type { Observation } from "./statistics.ts";

export type PacketPlan = Pick<Plan, "packages" | "corpus">;

export function configFor(plan: PacketPlan, variant: Variant): string {
  assert.ok(variant === "A" || variant === "B");
  return JSON.stringify({
    jsPlugins: [path.join(plan.packages[variant], "dist/index.mjs")],
    settings: { vize: { preset: "incremental" } },
    rules: { "vize/a11y/alt-text": "warn", "vize/vue/no-multi-spaces": "warn" },
  });
}

export function commandFor(
  plan: PacketPlan,
  variant: Variant,
  phase: ProcessPacket["phase"],
): readonly string[] {
  assert.ok(variant === "A" || variant === "B");
  assert.ok(phase === "preflight" || phase === "warmup" || phase === "measured");
  const args = [
    process.execPath,
    path.join(plan.packages[variant], "dist/cli.mjs"),
    "-f",
    "json",
    "--threads",
    "1",
    "jsx-1000",
  ];
  return phase === "preflight" ? args : ["/usr/bin/time", "-l", ...args];
}

interface ExpectedInvocation {
  readonly id: string;
  readonly variant: Variant;
  readonly phase: "warmup" | "measured";
  readonly metadata: Omit<Observation, "cpuSeconds" | "wallSeconds" | "maxRssBytes"> | null;
}

function expectedSequence(): readonly ExpectedInvocation[] {
  const expected: ExpectedInvocation[] = SPEC.warmups.map((variant, index) => ({
    id: `warmup-${index}`,
    variant,
    phase: "warmup",
    metadata: null,
  }));
  for (const block of schedule()) {
    for (const [pairPosition, condition] of block.conditions.entries()) {
      for (const processPosition of [0, 1] as const) {
        const variant = PAIRS[condition][processPosition];
        expected.push({
          id: `c${block.cycle}-r${block.row}-p${pairPosition}-s${processPosition}`,
          variant,
          phase: "measured",
          metadata: {
            cycle: block.cycle,
            row: block.row,
            pairPosition,
            processPosition,
            condition,
            variant,
          },
        });
      }
    }
  }
  assert.equal(expected.length, 264);
  return expected;
}

/** Bind each accepted metric to one distinct, chronologically planned source invocation. */
export function validateSequence(
  plan: PacketPlan,
  records: readonly ProcessPacket[],
  expectedReport: unknown,
): readonly Observation[] {
  const expected = expectedSequence();
  assert.equal(
    records.length,
    expected.length,
    "eight warmups and 256 measured invocations are required",
  );
  assert.equal(
    new Set(records.map((record) => record.id)).size,
    records.length,
    "duplicate invocation ID",
  );
  const observations: Observation[] = [];
  for (const [index, invocation] of expected.entries()) {
    const record = records[index];
    assert.ok(record);
    assert.equal(record.id, invocation.id, "invocation ID or chronology changed");
    assert.equal(record.variant, invocation.variant, `${record.id}: actual source label changed`);
    assert.equal(record.phase, invocation.phase, `${record.id}: phase changed`);
    assert.equal(
      record.predecessorVariant,
      index === 0 ? null : expected[index - 1]?.variant,
      `${record.id}: predecessor source changed`,
    );
    assert.deepEqual(
      record.command,
      commandFor(plan, invocation.variant, invocation.phase),
      `${record.id}: command does not execute the planned source`,
    );
    assert.equal(
      record.config,
      configFor(plan, invocation.variant),
      `${record.id}: config does not load the planned source`,
    );
    assert.equal(record.cwd, plan.corpus, `${record.id}: corpus cwd changed`);
    assert.equal(record.status, 0, `${record.id}: unsuccessful invocation`);
    assert.equal(record.signal, null, `${record.id}: signaled invocation`);
    assert.equal(record.error, null, `${record.id}: failed invocation`);
    assert.deepEqual(
      normalizedReport(record.stdout),
      expectedReport,
      `${record.id}: complete normalized report changed`,
    );
    nativeCounters(record.nativeRaw);
    const resources = parseDarwinTime(record.stderr);
    assert.deepEqual(
      record.resources,
      resources,
      `${record.id}: resources differ from original time packet`,
    );
    if (invocation.metadata === null) {
      assert.equal(
        record.observation,
        null,
        `${record.id}: warmup cannot enter measured observations`,
      );
    } else {
      const observation: Observation = {
        ...invocation.metadata,
        cpuSeconds: resources.cpuSeconds,
        wallSeconds: resources.wallSeconds,
        maxRssBytes: resources.maxRssBytes,
      };
      assert.deepEqual(
        record.observation,
        observation,
        `${record.id}: observation metadata or metrics changed`,
      );
      observations.push(observation);
    }
  }
  validateObservations(observations);
  return observations;
}
