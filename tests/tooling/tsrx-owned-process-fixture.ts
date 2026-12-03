/** Strict typed process-group transport fixture; never product or backend code. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";
const [mode, marker] = process.argv.slice(2);
if (mode === "clean") {
  writeSync(1, Buffer.from([0xff, 0, 0x61]));
  writeSync(2, Buffer.from([0xfe, 0, 0x62]));
} else if (mode === "environment") {
  writeSync(1, JSON.stringify(process.env));
} else if (mode === "grandchild") {
  assert(marker);
  writeFileSync(marker, String(process.pid));
  writeSync(1, "grandchild ready\n");
  writeSync(2, "grandchild stderr\n");
  setInterval(() => writeSync(1, "grandchild live\n"), 20);
  process.send?.("ready");
} else if (mode === "orphan" || mode === "timeout-grandchild") {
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
    if (mode === "orphan") process.exit(0);
    else {
      writeSync(1, "parent remains live\n");
      setInterval(() => {}, 1000);
    }
  });
} else throw new Error("unknown typed process-group fixture mode");
