import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

// Deterministic failure injection in this named test fixture only. A payload
// subprocess imports the same preload but never matches the owner entry path.
if (
  ["1", "write-failure"].includes(process.env.VIZE_LITERAL_TEST_CLOSE_FAULT ?? "") &&
  process.argv[1]?.endsWith("/literal-style-process-owner.ts")
) {
  const marker = process.env.VIZE_LITERAL_TEST_DRAIN_MARKER;
  if (marker === undefined) throw new Error("Drain ordering marker required");
  const originalWrite = fs.writeFileSync;
  const originalKill = process.kill.bind(process);
  fs.writeFileSync = (...args: Parameters<typeof fs.writeFileSync>): void => {
    const selected =
      typeof args[0] === "string" && args[0].endsWith(".child-status.json.direct.json");
    if (selected && process.env.VIZE_LITERAL_TEST_CLOSE_FAULT === "write-failure")
      throw new Error("injected direct-status write failure");
    originalWrite(...args);
    if (selected) originalKill(process.pid, "SIGKILL");
  };
  process.kill = (pid: number, signal?: string | number): true => {
    if (pid < 0 && signal === "SIGKILL") originalWrite(marker, JSON.stringify({ pid, signal }));
    return originalKill(pid, signal);
  };
  syncBuiltinESMExports();
}
