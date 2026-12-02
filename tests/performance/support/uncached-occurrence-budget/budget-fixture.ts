import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const mode = process.argv[2];
if (mode === "normal") process.stdout.write("payload-complete\n");
else if (mode === "zero-with-descendant" || mode === "timeout-with-descendant") {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "descendant"], {
    stdio: "inherit",
  });
  child.unref();
  if (mode === "timeout-with-descendant") setInterval(() => {}, 1000);
} else if (mode === "descendant") {
  process.on("SIGTERM", () => {});
  setTimeout(() => {
    process.stdout.write("delayed-descendant-write\n");
  }, 500);
  setInterval(() => {}, 1000);
} else throw new Error("unknown bounded process-group control");
