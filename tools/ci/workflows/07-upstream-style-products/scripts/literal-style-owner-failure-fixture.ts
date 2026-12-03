import { readFileSync, writeFileSync } from "node:fs";

const [mode, pidFile, startedPath] = process.argv.slice(2);
if (mode !== "loop" && mode !== "signal-owner") throw new Error("Expected fixture mode");
if (pidFile !== undefined) writeFileSync(pidFile, String(process.pid));
if (mode === "signal-owner") {
  if (startedPath === undefined) throw new Error("Known started receipt required");
  const deadline = Date.now() + 3000;
  while (true) {
    let ready = false;
    try {
      const row: unknown = JSON.parse(readFileSync(startedPath, "utf8"));
      ready =
        row !== null &&
        typeof row === "object" &&
        !Array.isArray(row) &&
        Object.keys(row).join(",") === "pid" &&
        "pid" in row &&
        row.pid === process.pid;
    } catch {
      // Wait for this one receipt's complete publication, never retry a child.
    }
    if (ready) break;
    if (Date.now() >= deadline) throw new Error("Owner did not retain the matching child PID");
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  process.kill(process.ppid, "SIGKILL");
}
setInterval(() => {}, 1000);
