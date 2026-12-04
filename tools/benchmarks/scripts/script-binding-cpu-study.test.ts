import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeCpuUsage } from "./script-binding-cpu-study.ts";

const original = `Command exited with non-zero status 1
    User time (seconds): 0.72
    System time (seconds): 0.03
    Elapsed (wall clock) time (h:mm:ss or m:ss): 0:00.79
    Major (requiring I/O) page faults: 0
    Minor (reclaiming a frame) page faults: 1447
    Voluntary context switches: 65
    Involuntary context switches: 9
    Exit status: 1
`;

void test("original GNU resource fields retain CPU, child elapsed and nonzero exit independently", () => {
  assert.deepEqual(nativeCpuUsage(original), {
    userSeconds: 0.72,
    systemSeconds: 0.03,
    elapsedMs: 790,
    exitCode: 1,
    voluntaryContextSwitches: 65,
    involuntaryContextSwitches: 9,
    minorFaults: 1447,
    majorFaults: 0,
  });
  assert.equal(nativeCpuUsage(original.replace("0:00.79", "1:02:03.45")).elapsedMs, 3723450);
  assert.throws(() => nativeCpuUsage(original + "User time (seconds): 1.00\n"));
  assert.throws(() => nativeCpuUsage(original.replace("0.72", "NaN")));
  assert.throws(() => nativeCpuUsage(original.replace("0.72", "-0.72")));
  assert.throws(() => nativeCpuUsage(original.replace("0.72", "0.00").replace("0.03", "0.00")));
  assert.throws(() => nativeCpuUsage(original.replace("Exit status: 1", "")));
});
