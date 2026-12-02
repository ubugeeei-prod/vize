import assert from "node:assert/strict";
import { test } from "node:test";
import { observerIo, observerStat } from "./observer-meter.ts";

test("observer self CPU stays distinct from waited-child CPU with complex comm text", () => {
  const fields = Array(25).fill("0") as string[];
  fields[0] = "S";
  for (const [index, value] of [
    [11, 17],
    [12, 23],
    [13, 1100],
    [14, 1200],
    [19, 555],
  ] as const)
    fields[index] = String(value);
  assert.deepEqual(observerStat(`123 (node (observer)) ${fields.join(" ")}`), {
    pid: 123,
    startTicks: 555,
    selfUserTicks: 17,
    selfSystemTicks: 23,
    waitedChildUserTicks: 1100,
    waitedChildSystemTicks: 1200,
  });
  fields[11] = "NaN";
  assert.throws(() => observerStat(`123 (node) ${fields.join(" ")}`));
});

test("all reported observer IO counters are retained without confusing logical and physical bytes", () => {
  assert.deepEqual(
    observerIo(
      "rchar: 2627334410\nwchar: 991\nsyscr: 21\nsyscw: 15\nread_bytes: 4096\nwrite_bytes: 8192\ncancelled_write_bytes: 0\n",
    ),
    {
      rchar: 2627334410,
      wchar: 991,
      syscr: 21,
      syscw: 15,
      read_bytes: 4096,
      write_bytes: 8192,
      cancelled_write_bytes: 0,
    },
  );
  assert.throws(() => observerIo("read_bytes: unavailable"));
  assert.throws(() => observerIo("read_bytes: -1"));
  assert.throws(() => observerIo("read_bytes: 4096\nwrite_bytes: 8192"));
});
