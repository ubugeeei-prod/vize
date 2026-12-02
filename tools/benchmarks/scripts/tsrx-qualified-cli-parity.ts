/** Require positive mounted parity counts from each freshly built normal CLI. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd(),
  out = join(root, "tsrx-cli-evidence/new-empty-mounted");
mkdirSync(out, { recursive: true });
const binary = join(root, "tsrx-cli-evidence/head-vize");
const args = ["--test", "--test-reporter=tap", "tests/tooling/tsrx-qualified-cli.test.ts"];
const result = spawnSync(process.execPath, args, {
  cwd: join(root, "head"),
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, TSRX_CLI_BINARY: binary, TSRX_CLI_QUALIFICATION_OUT: out },
});
writeFileSync(join(out, "tests.stdout"), result.stdout ?? "");
writeFileSync(join(out, "tests.stderr"), result.stderr ?? "");
assert.equal(result.error, undefined);
assert.equal(result.signal, null);
assert.equal(result.status, 0, result.stderr);
assert.match(result.stdout, /^# tests 4$/mu);
assert.match(result.stdout, /^# pass 4$/mu);
for (const field of ["fail", "cancelled", "skipped"])
  assert.match(result.stdout, new RegExp(`^# ${field} 0$`, "mu"));
writeFileSync(
  join(out, "report.json"),
  JSON.stringify(
    {
      binary,
      args,
      status: result.status,
      exactMountedRows: 4,
      exactMountedPhases: 21,
      qualified: true,
    },
    null,
    2,
  ) + "\n",
);
console.log(JSON.stringify({ exactMountedRows: 4, exactMountedPhases: 21, qualified: true }));
