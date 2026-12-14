const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const marker = process.argv[2];
if (process.argv[3] === "child") {
  writeFileSync(marker + ".started", String(process.pid));
  setTimeout(() => writeFileSync(marker, "escaped"), 2200);
} else {
  spawn(process.execPath, [__filename, marker, "child"], { stdio: "ignore" });
  setInterval(() => process.stdout.write("."), 1000);
}
