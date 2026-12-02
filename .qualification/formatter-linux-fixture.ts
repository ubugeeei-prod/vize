/** Linux supervisor control only; never a formatter or product measurement. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { cpuAffinityFromStatus } from "./formatter-host.ts";
assert.equal(process.platform, "linux");
process.stdout.write(
  JSON.stringify({
    home: process.env.HOME ?? null,
    tasks: readdirSync("/proc/self/task").map((tid) => ({
      tid,
      cpus: cpuAffinityFromStatus(readFileSync(`/proc/self/task/${tid}/status`, "utf8")),
    })),
  }) + "\n",
);
