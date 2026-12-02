// External observer-only counters. The canonical observer and its capture stay unchanged.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { assertMeter, finite, integer, json, record } from "./validation.ts";

export function observerStat(text: string) {
  const end = text.lastIndexOf(")");
  assert.ok(end >= 0, "a process stat must contain its comm field");
  const fields = text
    .slice(end + 1)
    .trim()
    .split(/\s+/u);
  const counter = (index: number) => {
    const value = Number(fields[index]);
    assert.ok(Number.isSafeInteger(value) && value >= 0, `stat field ${index}`);
    return value;
  };
  return {
    pid: Number(text.slice(0, text.indexOf(" "))),
    startTicks: counter(19),
    selfUserTicks: counter(11),
    selfSystemTicks: counter(12),
    waitedChildUserTicks: counter(13),
    waitedChildSystemTicks: counter(14),
  };
}

export function observerIo(text: string) {
  const counters = Object.fromEntries(
    text
      .trim()
      .split("\n")
      .map((line) => {
        const [key, raw] = line.split(":");
        const value = Number(raw?.trim());
        assert.ok(
          key && Number.isSafeInteger(value) && value >= 0,
          "an IO counter must be a nonnegative integer",
        );
        return [key, value] as const;
      }),
  );
  for (const key of [
    "rchar",
    "wchar",
    "syscr",
    "syscw",
    "read_bytes",
    "write_bytes",
    "cancelled_write_bytes",
  ])
    integer(counters[key]);
  return counters;
}

export async function meterObserver(
  pid: number,
  evidence: string,
  output: string,
  procRoot = "/proc",
) {
  assert.equal(process.platform, "linux");
  const clockTicksPerSecond = Number(
    execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim(),
  );
  assert.ok(Number.isSafeInteger(clockTicksPerSecond) && clockTicksPerSecond > 0);
  const descriptor = fs.openSync(output, "wx");
  let identity: number | undefined;
  let lastAttempt = -1;
  let rows = 0;
  let gaps = 0;
  let validCpuIoRows = 0;
  let cadenceRows = 0;
  let first: ReturnType<typeof observerStat> | undefined;
  let last: ReturnType<typeof observerStat> | undefined;
  let firstIo: ReturnType<typeof observerIo> | undefined;
  let lastIo: ReturnType<typeof observerIo> | undefined;
  const summary = () => ({
    pid,
    startTicks: identity,
    rows,
    clockTicksPerSecond,
    validCpuIoRows,
    cadenceRows,
    qualified: validCpuIoRows > 0 && cadenceRows > 0,
    firstIo,
    lastIo,
    counterGaps: gaps,
    first,
    last,
    scope:
      "Observer PID self counters only; waited child counters remain separate. Last sample can precede exit; this is not final rusage or complete cadence.",
    captureChanged: false,
  });
  try {
    while (fs.existsSync(path.join(procRoot, String(pid)))) {
      const row: Record<string, unknown> = {
        observedAt: Date.now() / 1000,
        monotonicMs: performance.now(),
      };
      try {
        const stat = observerStat(
          fs.readFileSync(path.join(procRoot, String(pid), "stat"), "utf8"),
        );
        assert.equal(stat.pid, pid);
        if (identity === undefined) identity = stat.startTicks;
        if (stat.startTicks !== identity) {
          fs.writeSync(descriptor, `${JSON.stringify({ ...row, reusedPid: true })}\n`);
          break;
        }
        const io = observerIo(fs.readFileSync(path.join(procRoot, String(pid), "io"), "utf8"));
        const after = observerStat(
          fs.readFileSync(path.join(procRoot, String(pid), "stat"), "utf8"),
        );
        assert.equal(after.pid, pid);
        assert.equal(after.startTicks, identity, "CPU and IO must belong to the same PID lifetime");
        first ??= stat;
        last = stat;
        row.cpu = stat;
        validCpuIoRows++;
        firstIo ??= io;
        lastIo = io;
        row.io = io;
      } catch (error) {
        gaps++;
        row.counterGap = error instanceof Error ? error.name : typeof error;
      }
      const samplingFile = path.join(evidence, "process-sampling.json");
      try {
        const before = fs.statSync(samplingFile, { bigint: true });
        const value = record(json(samplingFile));
        const retention = record(value.retention);
        const count = integer(retention.observationAttempts, 1);
        const attemptStart = finite(retention.lastAttemptAt, 1);
        const observedPackets = integer(retention.observedPackets);
        const retainedPackets = integer(retention.retainedPackets);
        const droppedPackets = integer(retention.droppedPackets);
        assert.ok(retainedPackets <= observedPackets);
        const after = fs.statSync(samplingFile, { bigint: true });
        assert.equal(before.mtimeNs, after.mtimeNs, "avoid racing a capture write");
        if (count !== lastAttempt) {
          row.cadence = {
            attempts: count,
            attemptStart,
            completedWriteAtNs: after.mtimeNs.toString(),
            observedPackets,
            retainedPackets,
            droppedPackets,
          };
          lastAttempt = count;
          cadenceRows++;
        }
      } catch (error) {
        row.cadenceGap = error instanceof Error ? error.name : typeof error;
      }
      fs.writeSync(descriptor, `${JSON.stringify(row)}\n`);
      rows++;
      await setTimeout(50);
    }
  } finally {
    fs.closeSync(descriptor);
    fs.writeFileSync(`${output}.summary.json`, JSON.stringify(summary(), null, 2), { flag: "wx" });
  }
  assertMeter(summary(), pid);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await meterObserver(Number(process.argv[2]), process.argv[3]!, process.argv[4]!);
}
