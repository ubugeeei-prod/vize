// Finite process fixtures for observer Linux integration; no Vize backend.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

const mode = process.argv[2];
if (mode === "premature") {
  process.stdout.write("premature\n");
  process.exit(0);
}
if (mode === "hang") {
  process.stdin.resume();
  setInterval(() => {}, 1_000);
  setTimeout(() => process.exit(2), 10_000);
} else {
  assert.equal(mode, "root");
  let native: ChildProcess | null = null;
  const fallback = setTimeout(() => {
    process.exitCode = 2;
    if (native === null) process.exit(2);
    native.kill("SIGTERM");
  }, 10_000);
  const lines = createInterface({ input: process.stdin });
  const commands = lines[Symbol.asyncIterator]();
  assert.equal((await commands.next()).value, "start");
  native = spawn("/usr/bin/sleep", ["10"], { stdio: "ignore" });
  const closed = new Promise<void>((resolve, reject) => {
    native.once("close", () => resolve());
    native.once("error", reject);
  });
  assert.ok(native.pid);
  process.stdout.write(String(native.pid) + "\n");
  const ownedNative = native;
  let stopped = false;
  void commands.next().then(({ value }) => {
    stopped = value === "stop";
    if (!stopped) process.exitCode = 3;
    ownedNative.kill("SIGTERM");
  });
  await closed;
  if (!stopped) process.exitCode = 2;
  clearTimeout(fallback);
  lines.close();
  process.stdin.destroy();
}
