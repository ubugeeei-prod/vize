/** Strict-checked synthetic children only; never a product/backend substitute. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const [mode, marker] = process.argv.slice(2);
if (mode === "timeout") {
  process.stdout.write("partial stdout\n");
  process.stderr.write("partial stderr\n");
  setInterval(() => {}, 1_000);
} else if (mode === "invalid-utf8") {
  process.stdout.write(Buffer.from([0xc3, 0x28]));
  process.stderr.write(Buffer.from([0xff]));
} else if (mode === "success") {
  process.stdout.write("complete stdout\n");
  process.stderr.write("complete stderr\n");
} else if (mode === "grandchild") {
  assert(marker);
  writeFileSync(marker, String(process.pid));
  process.stdout.write("grandchild stdout\n");
  process.stderr.write("grandchild stderr\n");
  setInterval(() => {
    process.stdout.write("still live\n");
  }, 10);
  process.send?.("ready");
} else if (mode === "exit0-grandchild" || mode === "timeout-grandchild") {
  assert(marker);
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "grandchild", marker], {
    stdio: ["ignore", 1, 2, "ipc"],
  });
  child.once("error", (error) => {
    throw error;
  });
  child.once("message", (message) => {
    assert.equal(message, "ready");
    child.disconnect();
    if (mode === "exit0-grandchild") process.exit(0);
    else {
      process.stdout.write("parent remains live\n");
      setInterval(() => {}, 1_000);
    }
  });
} else throw new Error("unknown synthetic process mode");
