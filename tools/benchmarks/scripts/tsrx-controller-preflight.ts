/** Positive controller counts precede any heavy product build or measurement. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";

const out = join(process.cwd(), "tsrx-protocol-evidence");
mkdirSync(out, { recursive: true });
const args = [
  "--test",
  "--test-reporter=tap",
  "tests/tooling/tsrx-cli-protocol.test.ts",
  "tests/tooling/tsrx-cli-lint-witness.test.ts",
  "tests/tooling/tsrx-build-capture.test.ts",
];
const child = spawnSync(process.execPath, args, {
  maxBuffer: 16 * 1024 * 1024,
  env: { ...process.env, TSRX_PROTOCOL_EVIDENCE: out },
});
writeFileSync(join(out, "controller.stdout.bin"), child.stdout ?? Buffer.alloc(0));
writeFileSync(join(out, "controller.stderr.bin"), child.stderr ?? Buffer.alloc(0));
writeFileSync(
  join(out, "controller.status.json"),
  JSON.stringify({
    args,
    status: child.status,
    signal: child.signal,
    error: child.error?.message ?? null,
  }) + "\n",
);
assert.equal(child.error, undefined);
assert.equal(child.signal, null);
assert.equal(child.status, 0);
const stdout = fatalUtf8(child.stdout);
assert.match(stdout, /^# tests 17$/mu);
assert.match(stdout, /^# pass 17$/mu);
for (const field of ["fail", "cancelled", "skipped"])
  assert.match(stdout, new RegExp(`^# ${field} 0$`, "mu"));
process.stdout.write(stdout);
