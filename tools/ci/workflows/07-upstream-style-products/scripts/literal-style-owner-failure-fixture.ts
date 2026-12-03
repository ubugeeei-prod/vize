import { writeFileSync } from "node:fs";

const [mode, pidFile] = process.argv.slice(2);
if (mode !== "loop" && mode !== "signal-owner") throw new Error("Expected fixture mode");
if (pidFile !== undefined) writeFileSync(pidFile, String(process.pid));
if (mode === "signal-owner") process.kill(process.ppid, "SIGKILL");
setInterval(() => {}, 1000);
