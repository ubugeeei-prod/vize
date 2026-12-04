/** Stage immutable source modules without mutating the driver checkout. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

assert.ok(process.env.RUNNER_TEMP);
const directory = join(process.env.RUNNER_TEMP, "filter-sources");
mkdirSync(directory, { recursive: false });
const sources: Record<string, string> = {};
for (const side of ["base", "head"]) {
  const sha = process.env[`${side.toUpperCase()}_SHA`];
  assert.ok(sha);
  assert.match(sha, /^[0-9a-f]{40}$/);
  execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", sha]);
  const actual = execFileSync("git", ["rev-parse", `${sha}^{commit}`], { encoding: "utf8" }).trim();
  assert.equal(actual, sha);
  const source = execFileSync("git", ["show", `${sha}:npm/builder/vite/src/utils/filter.ts`]);
  writeFileSync(join(directory, `${side}-filter.ts`), source);
  sources[side] = sha;
}
writeFileSync(
  join(directory, "commits.json"),
  JSON.stringify(
    {
      ...sources,
      driver: process.env.GITHUB_SHA,
      runner: process.env.RUNNER_NAME,
      workflow: process.env.GITHUB_WORKFLOW_REF,
      run: process.env.GITHUB_RUN_ID,
    },
    null,
    2,
  ),
);
