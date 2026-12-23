// Stands for a worker that a time limit kills while its child still runs.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

spawn(process.execPath, [fileURLToPath(new URL("owner.ts", import.meta.url))], {
  stdio: ["ignore", "inherit", "ignore"],
});
