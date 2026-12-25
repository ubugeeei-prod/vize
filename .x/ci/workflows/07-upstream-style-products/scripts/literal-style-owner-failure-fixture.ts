import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export function assertExpectedOwner(expected: string | undefined): number {
  if (
    expected === undefined ||
    !/^[1-9][0-9]+$/.test(expected) ||
    Number(expected) <= 1 ||
    Number(expected) !== process.ppid
  )
    throw new Error("Expected original owner PID does not match the current parent");
  return Number(expected);
}
async function main(): Promise<void> {
  const [mode, pidFile, startedPath] = process.argv.slice(2);
  if (mode !== "loop" && mode !== "signal-owner" && mode !== "exit-with-writer")
    throw new Error("Expected fixture mode");
  if (mode === "exit-with-writer") {
    if (pidFile === undefined) throw new Error("Owned writer PID path required");
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "loop"], {
      stdio: ["ignore", 1, 2],
    });
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    if (child.pid === undefined) throw new Error("Writer PID unavailable");
    writeFileSync(pidFile, String(child.pid));
    child.unref();
    process.exitCode = 7;
    return;
  }
  const expectedOwner = process.env.VIZE_LITERAL_EXPECTED_OWNER_PID;
  if (mode === "signal-owner") assertExpectedOwner(expectedOwner);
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
    process.kill(assertExpectedOwner(expectedOwner), "SIGKILL");
  }
  setInterval(() => {}, 1000);
}
if (import.meta.main) await main();
