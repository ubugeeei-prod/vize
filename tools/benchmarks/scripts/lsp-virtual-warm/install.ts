import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";

assert(process.env.RUNNER_TEMP);
const installed = spawnSync(
  "npm",
  [
    "install",
    "--prefix",
    path.join(process.env.RUNNER_TEMP, "virtual-warm-tools"),
    "--ignore-scripts",
    "--no-package-lock",
    "--no-audit",
    "--no-fund",
    "@typescript/typescript-linux-x64@7.0.2",
    "vue@3.6.0-beta.10",
  ],
  { stdio: "inherit" },
);
assert.equal(installed.status, 0);
