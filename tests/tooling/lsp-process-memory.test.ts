import assert from "node:assert/strict";
import { test } from "node:test";
import {
  procEntryStillAlive,
  procStatHasAddressSpace,
  reconcilePssSnapshot,
} from "../../tools/benchmarks/scripts/lsp-vs-volar-metrics.ts";

test("PSS snapshots drop only members that exited during the memory read", () => {
  const members = [{ pid: 1 }, { pid: 2 }, { pid: 3 }];
  const pss = new Map([
    [1, 10],
    [2, null],
    [3, null],
  ]);
  const snapshot = reconcilePssSnapshot(
    members,
    (pid) => pss.get(pid) ?? null,
    (pid) => pid !== 2,
  );
  assert.deepEqual(snapshot, {
    members: [
      { member: { pid: 1 }, pssBytes: 10 },
      { member: { pid: 3 }, pssBytes: null },
    ],
    exited: 1,
  });
});

test("zombies no longer invalidate an otherwise complete PSS snapshot", () => {
  assert.equal(procStatHasAddressSpace(procMemoryStat()), true);
  assert.equal(procStatHasAddressSpace(procMemoryStat({ state: "Z", released: true })), false);
  assert.equal(procStatHasAddressSpace(procMemoryStat({ state: "X", released: true })), false);
});

/** Fields emitted by Linux do_task_stat, including values beyond the state letter. */
function procMemoryStat(
  options: {
    state?: string;
    threads?: string;
    flags?: string;
    released?: boolean;
    replace?: readonly [number, string];
  } = {},
): string {
  const fields = Array.from({ length: 25 }, () => "0");
  fields[0] = options.state ?? "R";
  fields[1] = "1";
  fields[6] = options.flags ?? "4194304";
  fields[17] = options.threads ?? "1";
  fields[19] = "100";
  fields[20] = options.released ? "0" : "1048576";
  fields[21] = options.released ? "0" : "256";
  fields[22] = "18446744073709551615";
  fields[23] = options.released ? "0" : "4194304";
  fields[24] = options.released ? "0" : "4202496";
  if (options.replace) fields[options.replace[0]] = options.replace[1];
  return `42 (node ) worker) ${fields.join(" ")}`;
}

test("PSS distinguishes exit_mm from a live unreadable address space", () => {
  const exiting = procMemoryStat({ flags: "4194308", released: true });
  assert.equal(procStatHasAddressSpace(exiting), false);
  const members = [
    { pid: 1, cpuTicks: 7 },
    { pid: 42, cpuTicks: 9 },
  ];
  assert.deepEqual(
    reconcilePssSnapshot(
      members,
      (pid) => (pid === 1 ? 1000 : null),
      (pid) => pid === 1 || procStatHasAddressSpace(exiting),
    ),
    { members: [{ member: members[0], pssBytes: 1000 }], exited: 1 },
  );

  for (const stat of [
    procMemoryStat({ flags: "4194308" }),
    procMemoryStat({ released: true }),
    procMemoryStat({ replace: [21, "0"] }),
    procMemoryStat({ flags: "4194308", released: true, replace: [23, "1"] }),
    procMemoryStat({ flags: "4194308", released: true, replace: [24, "1"] }),
  ]) {
    assert.equal(procStatHasAddressSpace(stat), true, stat);
    assert.deepEqual(
      reconcilePssSnapshot(
        members,
        (pid) => (pid === 1 ? 1000 : null),
        (pid) => pid === 1 || procStatHasAddressSpace(stat),
      ),
      {
        members: [
          { member: members[0], pssBytes: 1000 },
          { member: members[1], pssBytes: null },
        ],
        exited: 0,
      },
      "live or permission-restricted memory stays incomplete",
    );
  }
});

test("an exited leader cannot hide the address space of another thread", () => {
  for (const state of ["R", "S", "Z", "X"]) {
    const stat = procMemoryStat({ state, flags: "4194308", threads: "2", released: true });
    assert.equal(procStatHasAddressSpace(stat), true, stat);
    assert.deepEqual(
      reconcilePssSnapshot(
        [{ pid: 42 }],
        () => null,
        () => procStatHasAddressSpace(stat),
      ),
      { members: [{ member: { pid: 42 }, pssBytes: null }], exited: 0 },
    );
  }
});

test("incomplete and malformed proc memory state never proves a process exited", () => {
  for (const stat of [
    "42 (node worker) Z 1 0 0",
    procMemoryStat({ state: "?", flags: "4194308", released: true }),
    ...["0", "-1", "1e0", "unknown"].map((threads) =>
      procMemoryStat({ state: "Z", threads, released: true }),
    ),
    ...[
      [6, "4294967300"],
      [6, "4x"],
      [20, "NaN"],
      [21, "-1"],
      [23, ""],
      [24, "0x0"],
    ].map(([index, value]) =>
      procMemoryStat({ state: "Z", released: true, replace: [Number(index), String(value)] }),
    ),
  ])
    assert.equal(procStatHasAddressSpace(stat), true, stat);
});

test("unreadable process state keeps PSS incomplete unless the PID is known to be gone", () => {
  const members = [
    { pid: 1, cpuTicks: 7, rssPages: 1 },
    { pid: 42, cpuTicks: 9, rssPages: 10 },
  ];
  const sample = (failure: unknown) => {
    const reads: number[] = [];
    const snapshot = reconcilePssSnapshot(
      members,
      (pid) => (pid === 1 ? 1000 : null),
      (pid) =>
        procEntryStillAlive(pid, (reading) => {
          reads.push(reading);
          throw failure;
        }),
    );
    return { snapshot, reads };
  };
  for (const failure of [
    ...["EACCES", "EPERM", "EIO", "UNKNOWN"].map((code) =>
      Object.assign(new Error(code), { code }),
    ),
    new Error("unclassified read failure"),
    null,
    undefined,
    "unclassified failure",
  ]) {
    const { snapshot, reads } = sample(failure);
    assert.deepEqual(snapshot, {
      members: [
        { member: members[0], pssBytes: 1000 },
        { member: members[1], pssBytes: null },
      ],
      exited: 0,
    });
    assert.deepEqual(reads, [42, 42], "the existing single retry remains bounded");
  }
  for (const code of ["ENOENT", "ESRCH"]) {
    const { snapshot, reads } = sample(Object.assign(new Error(code), { code }));
    assert.deepEqual(reads, [42]);
    assert.deepEqual(snapshot, {
      members: [{ member: members[0], pssBytes: 1000 }],
      exited: 1,
    });
  }
});

test("PSS retries one transient live read and retains persistent failures", () => {
  const reads = new Map<number, number>();
  const alive = new Map<number, number>();
  const snapshot = reconcilePssSnapshot(
    [1, 2, 3, 4].map((pid) => ({ pid })),
    (pid) => {
      const count = (reads.get(pid) ?? 0) + 1;
      reads.set(pid, count);
      return pid === 1 ? 10 : pid === 2 && count === 2 ? 20 : null;
    },
    (pid) => {
      const count = (alive.get(pid) ?? 0) + 1;
      alive.set(pid, count);
      return pid !== 4 || count === 1;
    },
  );
  assert.deepEqual(snapshot, {
    members: [
      { member: { pid: 1 }, pssBytes: 10 },
      { member: { pid: 2 }, pssBytes: 20 },
      { member: { pid: 3 }, pssBytes: null },
    ],
    exited: 1,
  });
  assert.deepEqual(
    [...reads],
    [
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ],
  );
});
