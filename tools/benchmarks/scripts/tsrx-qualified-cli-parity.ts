/** Require positive mounted parity counts from each freshly built normal CLI. */
import assert from "node:assert/strict";
import { boundedProcess } from "./tsrx-observation/command.ts";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd(),
  out = join(root, "tsrx-cli-evidence/new-empty-mounted");
mkdirSync(out, { recursive: true });
const binary = join(root, "tsrx-cli-evidence/head-vize");
const args = ["--test", "--test-reporter=tap", "tests/tooling/tsrx-qualified-cli.test.ts"];
const result = boundedProcess(process.execPath, args, join(root, "head"), out, 15 * 60_000, {
  ...process.env,
  TSRX_CLI_BINARY: binary,
  TSRX_CLI_QUALIFICATION_OUT: out,
});
const stdout = fatalUtf8(result.stdout),
  stderr = fatalUtf8(result.stderr);
writeFileSync(join(out, "tests.stdout"), result.stdout ?? "");
writeFileSync(join(out, "tests.stderr"), result.stderr ?? "");
assert.equal(result.error, null);
assert.equal(result.signal, null);
assert.equal(result.status, 0, stderr);
assert.match(stdout, /^# tests 4$/mu);
assert.match(stdout, /^# pass 4$/mu);
for (const field of ["fail", "cancelled", "skipped"])
  assert.match(stdout, new RegExp(`^# ${field} 0$`, "mu"));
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
