import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Runs the complete fixture tests serially, preserving source compiler receipts. */
const result = spawnSync(
  process.execPath,
  [
    "--test",
    "--test-concurrency=1",
    "npm/native-host-fixture/test/application.test.ts",
    "npm/native-host-fixture/test/development.test.ts",
    "npm/native-host-fixture/test/simulator-overlay.test.ts",
  ],
  {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    env: process.env,
    stdio: "inherit",
  },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
