import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { baselinePartitions, admittedPartition } from "./n8n-baseline-partitions.mjs";
import { runBaselineProcesses } from "./n8n-baseline-processes.mjs";

const make = () => fs.mkdtempSync(path.join(os.tmpdir(), "vize-n8n-four-workers-"));
const jobs = (root: string, source: (index: number) => string, count = 4) =>
  Array.from({ length: count }, (_, index) => ({
    index,
    output: path.join(root, `worker-${index}`),
    command: process.execPath,
    args: ["--input-type=commonjs", "-e", source(index)],
    cwd: root,
    env: { ...process.env, NODE_OPTIONS: "" },
  }));
const barrier = (root: string, index: number, body: string) =>
  `const fs=require('node:fs');const root=${JSON.stringify(root)};fs.writeFileSync(root+'/${index}.ready','');const timer=setInterval(()=>{if(![0,1,2,3].every(i=>fs.existsSync(root+'/'+i+'.ready')))return;clearInterval(timer);${body}},5);`;

void test("fixed partitions cover small and uneven inventories and assign controls exactly once", () => {
  for (const length of [2, 3, 4, 5, 1369]) {
    const parts = baselinePartitions(length);
    assert.equal(parts.length, Math.min(length, 4));
    assert.deepEqual(
      parts.flatMap(({ start, end }) => Array.from({ length: end - start }, (_, i) => start + i)),
      Array.from({ length }, (_, i) => i),
    );
    assert.deepEqual(
      parts.filter(({ controls }) => controls),
      [parts.at(-1)],
    );
    const inventory = { files: Array.from({ length }) };
    for (const part of parts)
      assert.deepEqual(
        admittedPartition(inventory, { VIZE_N8N_BASELINE_PARTITION: JSON.stringify(part) }),
        part,
      );
    for (const index of [-1, 0.5, parts.length, "0"])
      assert.throws(() =>
        admittedPartition(inventory, {
          VIZE_N8N_BASELINE_PARTITION: JSON.stringify({ ...parts[0], index }),
        }),
      );
  }
});

void test("all four real workers overlap and retain complete streams in original worker order", async () => {
  const root = make();
  try {
    const result = await runBaselineProcesses(
      jobs(root, (index) =>
        barrier(root, index, `process.stdout.write('worker${index} 日本語\\r\\n');`),
      ),
      root,
      { deadlineMs: 2_000 },
    );
    assert.equal(result.status, 0);
    assert.equal(result.packet.failure, null);
    assert.equal(result.packet.workers.length, 4);
    assert.equal(result.stdout, [0, 1, 2, 3].map((i) => `worker${i} 日本語\r\n`).join(""));
    for (const [index, worker] of result.packet.workers.entries()) {
      assert.equal(worker.closed, true);
      assert.equal(worker.status, 0);
      assert.equal(worker.signal, null);
      assert.equal(worker.error, null);
      assert.deepEqual(
        fs.readFileSync(path.join(worker.output, "worker.stdout.bin")),
        Buffer.from(`worker${index} 日本語\r\n`),
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

void test("four workers share one output cap and all close when the fourth crosses it", async () => {
  const root = make();
  try {
    const result = await runBaselineProcesses(
      jobs(root, (index) =>
        barrier(root, index, "process.stdout.write('abc');setInterval(()=>{},1000);"),
      ),
      root,
      { deadlineMs: 2_000, maxBufferBytes: 10 },
    );
    assert.equal(result.status, 1);
    assert.equal(result.packet.failure, "shared original 32MiB output bound");
    assert.equal(result.packet.totalOutputBytes, 12);
    assert.equal(result.packet.workers.length, 4);
    assert.deepEqual(
      result.packet.workers.map(({ closed }: { closed: boolean }) => closed),
      [true, true, true, true],
    );
    assert.deepEqual(
      result.packet.workers.map(({ signal }: { signal: string | null }) => signal),
      Array(4).fill("SIGKILL"),
    );
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

void test("four workers retain the shared deadline and larger or reordered campaigns are refused", async () => {
  const root = make();
  try {
    const selected = jobs(root, () => "setInterval(()=>{},1000);");
    await assert.rejects(
      runBaselineProcesses(
        jobs(root, () => "", 5),
        root,
      ),
    );
    await assert.rejects(runBaselineProcesses([...selected].reverse(), root));
    assert.deepEqual(fs.readdirSync(root), []);
    const result = await runBaselineProcesses(selected, root, { deadlineMs: 100 });
    assert.equal(result.status, 1);
    assert.equal(result.packet.deadlineMs, 100);
    assert.equal(result.packet.failure, "shared original 900s deadline");
    assert.deepEqual(
      result.packet.workers.map(({ closed }: { closed: boolean }) => closed),
      [true, true, true, true],
    );
    assert.deepEqual(
      result.packet.workers.map(({ signal }: { signal: string | null }) => signal),
      Array(4).fill("SIGKILL"),
    );
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
