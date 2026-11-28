import assert from "node:assert/strict";

import { batch, resets, type Scenario } from "./fixture.ts";
export { labels, scenarios, order, type Label } from "./fixture.ts";
export { compare } from "./policy.ts";
export type Phase = {
  name: string;
  operations: number;
  wall_ns: number;
  cpu_ns: number;
  allocation_calls: number;
  peak_bytes_over_start: number;
  live_before: number;
  live_after: number;
};
export type Checked = {
  raw: Record<string, unknown>;
  phases: Phase[];
  metrics: Record<string, number>;
  oracle: Record<string, unknown> | null;
};
function record(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function number(value: unknown): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
  return value;
}
function string(value: unknown): string {
  assert.equal(typeof value, "string");
  return value as string;
}
export function check(
  raw: unknown,
  expectedLaunch: unknown,
  scenario: Scenario,
  stderr: string,
  transcript: Buffer,
): Checked {
  const value = record(raw);
  assert.deepEqual(value.launch, expectedLaunch, "immutable launch identity");
  assert.equal(value.complete, true);
  assert.equal(value.timed_out, false);
  assert.equal(value.cancelled, false);
  for (const key of [
    "primary_error",
    "cleanup_error",
    "rusage_error",
    "observer_rusage_error",
    "pty_after_error",
    "pty_reader_error",
    "stderr_reader_error",
  ])
    assert.equal(value[key], null, key);
  assert.deepEqual(value.pty_before, value.pty_after, "native PTY restoration");
  assert.equal(number(value.pty_bytes), transcript.length);
  const metrics: Record<string, number> = {};
  for (const key of [
    "cold_wall_ns",
    "cold_cpu_ns",
    "cold_user_ns",
    "cold_system_ns",
    "process_max_rss_kib",
    "request_wall_ns",
    "observer_cpu_ns",
  ])
    metrics[key] = number(value[key]);
  const lines = stderr.split(/\r?\n/u);
  const clocks = lines.filter((line) => line.startsWith("FRESCO_PTY_CLOCKS "));
  assert.equal(clocks.length, 1);
  const clock = record(JSON.parse(clocks[0]!.slice("FRESCO_PTY_CLOCKS ".length)));
  assert.equal(number(clock.native_pid), number(value.native_pid));
  assert.ok(
    number(clock.monotonic_resolution_ns) > 0 && number(clock.process_cpu_resolution_ns) > 0,
  );
  const phases = lines
    .filter((line) => line.startsWith("FRESCO_PTY_PHASE "))
    .map((line): Phase => {
      const phase = record(JSON.parse(line.slice("FRESCO_PTY_PHASE ".length)));
      const name = string(phase.name);
      const fields = Object.fromEntries(
        [
          "operations",
          "wall_ns",
          "cpu_ns",
          "allocation_calls",
          "peak_bytes_over_start",
          "live_before",
          "live_after",
        ].map((key) => [key, number(phase[key])]),
      ) as Omit<Phase, "name">;
      for (const key of [
        "wall_ns",
        "cpu_ns",
        "allocation_calls",
        "peak_bytes_over_start",
        "live_before",
        "live_after",
      ] as const)
        metrics[`phase:${name}:${key}`] = fields[key];
      return { name, ...fields };
    });
  const names = [
    "timer_control",
    "setup",
    "first_hook_install",
    "already_installed_calls",
    scenario === "default" ? "active_default_setup" : "active_lifecycle_batch",
    ...(scenario === "default" ? [] : ["teardown"]),
  ];
  assert.deepEqual(
    phases.map((phase) => phase.name),
    names,
  );
  for (const phase of phases)
    assert.equal(
      phase.operations,
      phase.name === "timer_control"
        ? 0
        : ["already_installed_calls", "active_lifecycle_batch"].includes(phase.name)
          ? batch
          : 1,
    );
  const oracles = lines.filter((line) => line.startsWith("FRESCO_PTY_ORACLE "));
  let oracle: Record<string, unknown> | null = null;
  if (scenario === "default") {
    assert.equal(value.exit, null);
    assert.equal(value.terminated_signal, 1, "real native SIGHUP termination");
    assert.equal(lines.filter((line) => line === "FRESCO_PTY_DEFAULT_READY").length, 1);
    assert.equal(oracles.length, 0);
  } else {
    assert.equal(value.exit, 0);
    assert.equal(value.terminated_signal, null);
    assert.equal(oracles.length, 1);
    oracle = record(JSON.parse(oracles[0]!.slice("FRESCO_PTY_ORACLE ".length)));
    number(oracle.total_client_wall_ns);
    const { total_client_wall_ns: _time, ...semantic } = oracle;
    assert.deepEqual(semantic, {
      scenario,
      operations: batch,
      width: 80,
      height: 24,
      simple_calls: scenario === "simple" ? batch : 0,
      siginfo_calls: scenario === "siginfo" ? batch : 0,
      information: Number(scenario === "siginfo"),
      observed_signal: scenario === "simple" ? 15 : scenario === "siginfo" ? 2 : 0,
      entry_errno: ["simple", "siginfo"].includes(scenario) ? 7 : 0,
      inherited_mask: true,
      entry_mask: Number(["simple", "siginfo"].includes(scenario)),
      callback_errors: 0,
      errors: 0,
    });
  }
  const text = transcript.toString("latin1");
  const signalParts = text.split("[FRESCO_SIGNAL_BEGIN]");
  const signalCount =
    scenario === "default" ? 1 : ["simple", "siginfo", "ignore"].includes(scenario) ? batch : 0;
  assert.equal(signalParts.length - 1, signalCount);
  for (const part of signalParts.slice(1)) {
    const end = scenario === "default" ? part.length : part.indexOf("[FRESCO_SIGNAL_END]");
    assert.ok(end >= 0);
    assert.equal(
      part.slice(0, end),
      resets,
      "every signal restores presentation before ordinary close",
    );
  }
  const closes = text.split("[FRESCO_CLOSE_BEGIN]");
  assert.equal(closes.length - 1, scenario === "default" ? 0 : batch);
  for (const part of closes.slice(1)) {
    const end = part.indexOf("[FRESCO_CLOSE_END]");
    assert.ok(end >= 0);
    assert.equal(part.slice(0, end), resets, "every close restores presentation");
  }
  return { raw: value, phases, metrics, oracle };
}
