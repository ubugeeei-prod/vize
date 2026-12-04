import { spawn } from "node:child_process";
import { writeFileSync, writeSync } from "node:fs";
import { fileURLToPath } from "node:url";

const marker = process.env.VIZE_LITERAL_DESCENDANT_MARKER;
if (marker === undefined) throw new Error("Descendant control marker required");
if (process.argv[2] === "leaf") {
  writeFileSync(marker + ".started", String(process.pid));
  setTimeout(() => {
    writeSync(1, Buffer.from([0xab]));
    writeSync(2, Buffer.from([0xcd]));
    writeFileSync(marker + ".late", "late");
  }, 2000);
} else {
  writeSync(1, Buffer.from([0xff]));
  writeSync(2, Buffer.from([0xfe]));
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "leaf"], {
    stdio: ["ignore", 1, 2],
  });
  child.once("spawn", () => process.exit(0));
  child.once("error", (error) => {
    throw error;
  });
}
