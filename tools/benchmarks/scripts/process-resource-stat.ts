/** Original Linux process-wide CPU counters; clock ticks are not wall time. */
import assert from "node:assert/strict";

export function processResourceStat(text: string, ticksPerSecond: number) {
  assert.ok(Number.isSafeInteger(ticksPerSecond) && ticksPerSecond > 0);
  const header = /^([1-9][0-9]*) \(/u.exec(text),
    end = text.lastIndexOf(")");
  assert.ok(header && end >= header[0].length);
  const fields = text
    .slice(end + 1)
    .trim()
    .split(/\s+/u);
  assert.ok(fields.length >= 20);
  const integer = (index: number) => {
    assert.match(fields[index], /^[0-9]+$/u);
    const n = Number(fields[index]);
    assert.ok(Number.isSafeInteger(n));
    return n;
  };
  assert.equal(fields[0], "Z", "only final unreaped process statistics qualify");
  assert.equal(integer(17), 1, "all other threads must have finished");
  const ownUserTicks = integer(11),
    ownSystemTicks = integer(12);
  const waitedChildUserTicks = integer(13),
    waitedChildSystemTicks = integer(14);
  return {
    pid: Number(header[1]),
    state: fields[0],
    threads: integer(17),
    ownUserTicks,
    ownSystemTicks,
    waitedChildUserTicks,
    waitedChildSystemTicks,
    startTicks: integer(19),
    ticksPerSecond,
    resolutionMs: 1000 / ticksPerSecond,
    ownCpuMs: ((ownUserTicks + ownSystemTicks) * 1000) / ticksPerSecond,
    waitedChildCpuMs: ((waitedChildUserTicks + waitedChildSystemTicks) * 1000) / ticksPerSecond,
  };
}
