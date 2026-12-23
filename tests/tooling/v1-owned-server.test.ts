import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const program = (name: string) =>
  fileURLToPath(new URL(`support/owned-server/${name}`, import.meta.url));

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    if (process.platform !== "linux") return true;
    // An exited but not yet reaped orphan is a zombie; it can no longer run.
    return !/^\d+ \(.*\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

/** Starts a program, ends it by a signal, and waits for its processes to end. */
async function endedBy(name: string, signal: NodeJS.Signals) {
  const child = spawn(process.execPath, [program(name)], { stdio: ["ignore", "pipe", "ignore"] });
  const line = await new Promise<string>((resolve) =>
    child.stdout.once("data", (chunk: Buffer) => resolve(String(chunk))),
  );
  const pids = line.trim().split(" ").map(Number);
  assert.equal(pids.length, 2);
  assert.deepEqual(pids.map(running), [true, true]);
  try {
    child.kill(signal);
    const deadline = Date.now() + 20_000;
    while (pids.some(running) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(pids.map(running), [false, false], `${name} after ${signal}`);
  } finally {
    for (const pid of pids) if (running(pid)) process.kill(pid, "SIGKILL");
  }
}

const skip = process.platform === "win32" ? "Windows has no signals or adopted processes" : false;

void test("a server ends when its owner is told to stop", { skip }, async () => {
  await endedBy("owner.ts", "SIGTERM");
  await endedBy("owner.ts", "SIGINT");
});

void test("a server ends when its owner's parent is killed", { skip }, async () => {
  await endedBy("worker.ts", "SIGKILL");
});
