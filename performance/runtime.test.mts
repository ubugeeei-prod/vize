/** Pure data/clock controls. No filesystem, child, native binary or measurement is invoked. */
import assert from "node:assert/strict";
import test from "node:test";
import { AGGREGATE_MS, CLEANUP_MS, COMMAND_MS, DECODE_STREAM_CAP, RAW_STREAM_CAP, PerformanceBudget, StreamCapture, completionDeadlineRefusal, decodeStreams, descendantIdentities, parseCpuList, parseProcStat, requireSuccessfulOutcome } from "./runtime.mts";
import type { CommandOutcome, ProcIdentity } from "./runtime.mts";

test("150min aggregate,15min command and2s drain are frozen with fake monotonic clock", () => {
  let now = 0n; const budget = new PerformanceBudget(() => now);
  assert.equal(AGGREGATE_MS, 9_000_000); assert.equal(COMMAND_MS, 900_000); assert.equal(CLEANUP_MS, 2_000);
  assert.equal(budget.timeout(), 900_000); now = 8_950_000_000_000n; assert.equal(budget.timeout(), 50_000);
  now = 9_000_000_000_000n; assert.throws(() => budget.timeout(), /deadline exhausted/);
});
test("fake-clock OS success after full or minremaining deadline refuses even if event-loop timer never ran", () => {
  for (const elapsedBeforeStartMs of [0, AGGREGATE_MS - 50_000]) {
    let now = 0n; const budget = new PerformanceBudget(() => now); now = BigInt(elapsedBeforeStartMs) * 1_000_000n;
    const started = budget.clock(), timeout = budget.timeout(), atDeadline = started + BigInt(timeout) * 1_000_000n;
    assert.equal(completionDeadlineRefusal(started, atDeadline, timeout, null), null);
    now = atDeadline + 1n;
    const original: CommandOutcome = { argv: ["/synthetic"], env: {}, cwd: "/synthetic", pid: 99, started_ns: started.toString(), finished_ns: budget.clock().toString(),
      status: { code: 0, signal: null, error: null }, timeout_ms: timeout, cleanup: [], capture_refusal: null, stdout: "", stderr: "" };
    const refusal = completionDeadlineRefusal(started, budget.clock(), timeout, null); assert.match(refusal ?? "", /deadline exceeded at completion/);
    assert.throws(() => requireSuccessfulOutcome(original), /deadline exceeded at completion/);
    assert.equal(original.status.code, 0); assert.equal(original.status.signal, null); assert.equal(original.status.error, null);
    assert.equal(completionDeadlineRefusal(started, budget.clock(), timeout, "first raw capture refusal"), "first raw capture refusal");
  }
});
test("raw stream caps are independent exact64MiB boundaries with durable-failure reason", () => {
  const capture = new StreamCapture(); assert.equal(capture.append("stdout", RAW_STREAM_CAP - 2), RAW_STREAM_CAP - 2); capture.append("stderr", RAW_STREAM_CAP);
  assert.equal(capture.refusal, null); assert.equal(capture.append("stdout", 3), 2); assert.match(capture.refusal ?? "", /stdout.*64MiB/);
  assert.equal(capture.append("stdout", 1024), 0); assert.equal(capture.stdout, RAW_STREAM_CAP + 1025); assert.equal(capture.stderr, RAW_STREAM_CAP);
  assert.equal(capture.stdoutRetained, RAW_STREAM_CAP); assert.equal(capture.stderrRetained, RAW_STREAM_CAP);
  assert.throws(() => capture.append("stderr", -1), /safe integer/);
});
test("decode refuses invalid UTF8 or >16MiB before text conversion", () => {
  assert.deepEqual(decodeStreams(Buffer.from("raw\n"), Buffer.alloc(0)), { stdout: "raw\n", stderr: "", refusal: null });
  assert.match(decodeStreams(Buffer.from([255]), Buffer.alloc(0)).refusal ?? "", /UTF8/);
  assert.match(decodeStreams(Buffer.alloc(DECODE_STREAM_CAP + 1), Buffer.alloc(0)).refusal ?? "", /16MiB/);
});
test("affinity is exact with no duplicate/unknown/descending syntax fallback", () => {
  assert.deepEqual(parseCpuList("2,4-6,9"), [2, 4, 5, 6, 9]);
  for (const value of ["", "2-1", "1,1", "0-2,2", "1 ", "all", "0-1000000"]) assert.throws(() => parseCpuList(value));
});
test("proc identity preserves parent/group/start across a command containing parentheses", () => {
  const tail = ["S", "9", "123", ...Array.from({ length: 16 }, () => "0"), "31415", "0"];
  const row = parseProcStat(`123 (odd ) executable (name)) ${tail.join(" ")}\n`);
  assert.deepEqual(row, { pid: 123, parent: 9, group: 123, start: "31415", state: "S" });
  const kernelTail = [...tail]; kernelTail[1] = "0"; kernelTail[2] = "0";
  assert.equal(parseProcStat(`2 (kthreadd) ${kernelTail.join(" ")}\n`).group, 0);
  assert.throws(() => parseProcStat("123 malformed"), /delimiters/);
});
test("cleanup selection includes orphaned group members and observed escaped descendants, excludes unrelated/zombies", () => {
  const rows: ProcIdentity[] = [
    { pid: 10, parent: 1, group: 10, start: "100", state: "S" },
    { pid: 11, parent: 1, group: 10, start: "101", state: "S" },
    { pid: 12, parent: 11, group: 12, start: "102", state: "S" },
    { pid: 13, parent: 12, group: 13, start: "103", state: "S" },
    { pid: 14, parent: 10, group: 10, start: "104", state: "Z" },
    { pid: 90, parent: 1, group: 90, start: "105", state: "S" },
  ];
  assert.deepEqual(descendantIdentities(rows, 10).map(row => row.pid), [11, 12, 13]);
});
test("failed status/capture/missingPID never become a successful command", () => {
  const original: CommandOutcome = { argv: ["/synthetic"], env: {}, cwd: "/synthetic", pid: 99, started_ns: "1", finished_ns: "2", status: { code: 0, signal: null, error: null }, timeout_ms: 100, cleanup: [], capture_refusal: null, stdout: "", stderr: "" };
  requireSuccessfulOutcome(original);
  assert.throws(() => requireSuccessfulOutcome({ ...original, status: { code: null, signal: "SIGKILL", error: null } }), /failed/);
  assert.throws(() => requireSuccessfulOutcome({ ...original, capture_refusal: "deadline" }), /refusal/);
  assert.throws(() => requireSuccessfulOutcome({ ...original, pid: null }), /PID/);
});
