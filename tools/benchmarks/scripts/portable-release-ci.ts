import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.VIZE_PUBLIC_VERSION || !process.env.RUNNER_TEMP)
  throw new Error("portable release inputs are missing");
const child = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("./portable-release-bench.ts", import.meta.url)),
    process.env.VIZE_PUBLIC_VERSION,
    join(process.env.RUNNER_TEMP, "vize-public-benchmark"),
    resolve("portable-public-results.json"),
  ],
  { stdio: "inherit" },
);
process.exitCode = child.status ?? 1;
