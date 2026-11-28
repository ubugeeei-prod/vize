import assert from "node:assert/strict";
import test from "node:test";
import { compare, role } from "./policy.ts";
import { batch, order, resets } from "./fixture.ts";
import { check } from "./protocol.ts";

const rows = (head: number, baseTwin = 100) =>
  order.map((label) => ({
    label,
    metrics: {
      cold_wall_ns: label.startsWith("head") ? head : label === "base-twin" ? baseTwin : 100,
    },
  }));

test("all positive paired regressions hold even with a large AA outlier", () => {
  const input = rows(101);
  input[3]!.metrics.cold_wall_ns = 1_000_000;
  const result = compare(input).cold_wall_ns!;
  assert.equal(result.reproducible_regression, true);
  assert.equal(result.positive_ab_pairs, 8);
  assert.equal(result.ab_deltas.length, 8);
  assert.equal(result.aa_deltas.length, 8);
  assert.equal(result.bb_deltas.length, 8);
});

test("stable equal controls retain every zero delta", () => {
  const result = compare(rows(100)).cold_wall_ns!;
  assert.deepEqual(result.ab_deltas, Array(8).fill(0));
  assert.equal(result.reproducible_regression, false);
  assert.equal(result.control_instability, false);
});

test("reproducible AA drift holds regardless of a favorable AB median", () => {
  const input = rows(99);
  for (let offset = 0; offset < 32; offset += 8) {
    input[offset + 3]!.metrics.cold_wall_ns = 101;
    input[offset + 5]!.metrics.cold_wall_ns = 101;
  }
  const result = compare(input).cold_wall_ns!;
  assert.equal(result.reproducible_regression, false);
  assert.equal(result.control_instability, true);
});

test("schedule, missing observations and invalid metrics fail closed", () => {
  assert.throws(() => compare(rows(100).slice(1)));
  const swapped = rows(100);
  [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
  assert.throws(() => compare(swapped));
  const invalid = rows(100);
  invalid[2]!.metrics.cold_wall_ns = Number.NaN;
  assert.throws(() => compare(invalid));
});

test("live heap is a separate review and observer cost remains diagnostic", () => {
  assert.equal(role("process_max_rss_kib"), "comparison");
  assert.equal(role("request_wall_ns"), "comparison");
  assert.equal(role("controller_wall_ns"), "comparison");
  assert.equal(role("controller_cpu_user_us"), "diagnostic");
  assert.equal(role("phase:active_lifecycle_batch:live_after"), "retained-storage");
  assert.equal(role("observer_cpu_ns"), "diagnostic");
  assert.equal(role("phase:timer_control:wall_ns"), "diagnostic");
});

function fixture() {
  const launch = { source_sha: "a".repeat(40), label: "base", scenario: "restore" };
  const phases = [
    "timer_control",
    "setup",
    "first_hook_install",
    "already_installed_calls",
    "active_lifecycle_batch",
    "teardown",
  ].map((name) => ({
    name,
    operations:
      name === "timer_control"
        ? 0
        : ["already_installed_calls", "active_lifecycle_batch"].includes(name)
          ? batch
          : 1,
    wall_ns: 1000,
    cpu_ns: 1000,
    allocation_calls: 0,
    peak_bytes_over_start: 0,
    live_before: 0,
    live_after: 0,
  }));
  const oracle = {
    scenario: "restore",
    operations: batch,
    width: 80,
    height: 24,
    simple_calls: 0,
    siginfo_calls: 0,
    information: 0,
    observed_signal: 0,
    entry_errno: 0,
    inherited_mask: true,
    entry_mask: 0,
    callback_errors: 0,
    errors: 0,
    total_client_wall_ns: 10000,
  };
  const stderr = [
    "FRESCO_PTY_CLOCKS " +
      JSON.stringify({ native_pid: 123, monotonic_resolution_ns: 1, process_cpu_resolution_ns: 1 }),
    ...phases.map((phase) => "FRESCO_PTY_PHASE " + JSON.stringify(phase)),
    "FRESCO_PTY_ORACLE " + JSON.stringify(oracle),
  ].join("\n");
  const transcript = Buffer.from(
    ("[FRESCO_CLOSE_BEGIN]" + resets + "[FRESCO_CLOSE_END]").repeat(batch),
  );
  const raw = {
    launch,
    complete: true,
    timed_out: false,
    cancelled: false,
    primary_error: null,
    cleanup_error: null,
    rusage_error: null,
    observer_rusage_error: null,
    native_pid: 123,
    exit: 0,
    terminated_signal: null,
    pty_before: { local: 1 },
    pty_after: { local: 1 },
    pty_after_error: null,
    pty_reader_error: null,
    stderr_reader_error: null,
    pty_bytes: transcript.length,
    cold_wall_ns: 10000,
    cold_cpu_ns: 10000,
    cold_user_ns: 5000,
    cold_system_ns: 5000,
    process_max_rss_kib: 1000,
    request_wall_ns: 12000,
    observer_cpu_ns: 1000,
  };
  return { launch, stderr, transcript, raw };
}

test("per-cycle restoration and exact native identity are required", () => {
  const value = fixture();
  assert.equal(
    check(value.raw, value.launch, "restore", value.stderr, value.transcript).phases.length,
    6,
  );
  assert.throws(() =>
    check(
      { ...value.raw, native_pid: 124 },
      value.launch,
      "restore",
      value.stderr,
      value.transcript,
    ),
  );
  assert.throws(() =>
    check(
      { ...value.raw, pty_after: { local: 2 } },
      value.launch,
      "restore",
      value.stderr,
      value.transcript,
    ),
  );
  const missing = Buffer.from(value.transcript.toString("latin1").replace(resets, ""), "latin1");
  assert.throws(() =>
    check(
      { ...value.raw, pty_bytes: missing.length },
      value.launch,
      "restore",
      value.stderr,
      missing,
    ),
  );
  assert.throws(() =>
    check(
      value.raw,
      value.launch,
      "restore",
      value.stderr.replace('"operations":16384', '"operations":16383'),
      value.transcript,
    ),
  );
});
