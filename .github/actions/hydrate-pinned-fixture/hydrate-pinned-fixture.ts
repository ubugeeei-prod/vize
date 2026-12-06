import { spawnSync } from "node:child_process";
import { join } from "node:path";

const [workspace, fixture] = process.argv.slice(2);
if (!workspace || !fixture) {
  throw new Error("Usage: hydrate-pinned-fixture.ts <source-checkout> <fixture-path-or-id>");
}

const result = spawnSync(
  process.execPath,
  [
    join(workspace, "tools/support/compat/fixtures/fixture-fetch.ts"),
    "fetch",
    "--jobs",
    "1",
    "--fixtures",
    fixture,
  ],
  { cwd: workspace, stdio: "inherit" },
);
if (result.error) throw result.error;
if (result.signal) throw new Error(`fixture hydration interrupted by ${result.signal}`);
process.exitCode = result.status ?? 1;
