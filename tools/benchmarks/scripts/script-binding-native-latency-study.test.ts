import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { latencyOrders } from "./script-binding-latency-study.ts";
import {
  committedNativeLatencyPlan,
  nativeLatencyPlan,
  nativeLatencySummary,
} from "./script-binding-native-latency-study.ts";

void test("the original Git plan and driver HEAD must match before timing eligibility", () => {
  const root = mkdtempSync(join(tmpdir(), "vize-native-plan-"));
  const outside = mkdtempSync(join(tmpdir(), "vize-native-plan-outside-"));
  try {
    const fixtureEnv = {
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      LC_ALL: "C",
    };
    const git = (...args: string[]) => {
      const run = spawnSync(
        "git",
        [
          "-C",
          root,
          "-c",
          "commit.gpgsign=false",
          "-c",
          "core.hooksPath=/dev/null",
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.invalid",
          ...args,
        ],
        { encoding: "utf8", env: fixtureEnv },
      );
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim();
    };
    const source = { base: "a".repeat(40), head: "b".repeat(40) };
    const value = {
      schema: "vize.native-latency-plan",
      version: 1,
      source,
      lane: "check-max",
      blocks: 32,
      corpusSfcFiles: 1000,
    };
    const bytes = JSON.stringify(value) + "\n";
    const plan = join(root, "plan.json");
    writeFileSync(plan, bytes);
    git("init", "--quiet");
    git("add", "plan.json");
    git("commit", "--quiet", "-m", "test: freeze native latency fixture");
    const driver = git("rev-parse", "HEAD");
    const options = { plan, source, driver, driverRoot: root };
    assert.deepEqual(committedNativeLatencyPlan(options).plan, value);
    writeFileSync(plan, JSON.stringify(value, null, 2) + "\n");
    assert.throws(
      () => committedNativeLatencyPlan(options),
      "even changed serialization is refused",
    );
    writeFileSync(plan, bytes);
    const external = join(outside, "plan.json");
    writeFileSync(external, bytes);
    assert.throws(() => committedNativeLatencyPlan({ ...options, plan: external }));
    writeFileSync(join(root, "untracked.json"), bytes);
    assert.throws(() =>
      committedNativeLatencyPlan({ ...options, plan: join(root, "untracked.json") }),
    );
    git("commit", "--quiet", "--allow-empty", "-m", "test: change driver identity");
    assert.throws(() => committedNativeLatencyPlan(options), "a stale driver SHA is refused");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

void test("native plan binds exact sources and fixed count before any observation", () => {
  const source = { base: "a".repeat(40), head: "b".repeat(40) };
  const plan = {
    schema: "vize.native-latency-plan",
    version: 1,
    source,
    lane: "check-max",
    blocks: 32,
    corpusSfcFiles: 1000,
  };
  assert.deepEqual(nativeLatencyPlan(plan, source), plan);
  assert.throws(() => nativeLatencyPlan({ ...plan, blocks: 12 }, source));
  assert.throws(() => nativeLatencyPlan({ ...plan, lane: "check" }, source));
  assert.throws(() => nativeLatencyPlan({ ...plan, threshold: 1.05 }, source));
  assert.throws(() => nativeLatencyPlan(plan, { ...source, head: "c".repeat(40) }));
  assert.throws(() =>
    nativeLatencyPlan(
      { ...plan, source: { base: source.base, head: source.base } },
      { base: source.base, head: source.base },
    ),
  );
});

void test("32 blocks give each arm eight observations in every position", () => {
  for (const arm of ["base", "head", "controlA", "controlB"] as const) {
    const positions = [0, 0, 0, 0];
    for (let block = 0; block < 32; block++) positions[latencyOrders[block % 4].indexOf(arm)]++;
    assert.deepEqual(positions, [8, 8, 8, 8]);
  }
});

void test("native summary keeps every adverse pair and rejects incomplete samples", () => {
  const base = Array.from({ length: 32 }, (_, i) => 100 + i);
  const head = base.map((n) => n * 1.125);
  head[31] = base[31] * 4;
  const result = nativeLatencySummary({ base, head, controlA: base, controlB: base });
  assert.equal(result.medianPairedRatio, 1.125);
  assert.equal(result.medianControlPairedRatio, 1);
  assert.equal(result.pairedRatios.length, 32);
  assert.equal(result.pairedRatios[31], 4);
  assert.throws(() =>
    nativeLatencySummary({ base, head: head.slice(1), controlA: base, controlB: base }),
  );
  assert.throws(() =>
    nativeLatencySummary({
      base,
      head: [...head.slice(0, 31), NaN],
      controlA: base,
      controlB: base,
    }),
  );
});
