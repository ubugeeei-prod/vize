// Finite process fixtures for observer Linux integration; no Vize backend.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const mode = process.argv[2];
if (mode === "premature") {
  process.stdout.write("premature\n");
  process.exit(0);
}
if (mode === "hang") {
  process.stdin.resume();
  setInterval(() => {}, 1_000);
} else {
  assert.equal(mode, "root");
  const native = spawn("/usr/bin/sleep", ["30"], { stdio: "ignore" });
  const closed = new Promise<void>((resolve, reject) => {
    native.once("close", () => resolve());
    native.once("error", reject);
  });
  assert.ok(native.pid);
  process.stdout.write(String(native.pid) + "\n");
  process.stdin.once("data", () => native.kill("SIGTERM"));
  process.stdin.once("end", () => native.kill("SIGTERM"));
  await closed;
  process.stdin.destroy();
}
