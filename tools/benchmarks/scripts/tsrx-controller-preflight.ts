/** Positive controller counts precede any heavy product build or measurement. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fatalUtf8 } from "./tsrx-cli-schema.ts";
import { boundedProcess } from "./tsrx-observation/command.ts";
import { verifyObserverPlan } from "./tsrx-observation/plan.ts";

const out = join(process.cwd(), "tsrx-protocol-evidence");
mkdirSync(out, { recursive: true });
const observerPlan = verifyObserverPlan(process.cwd());
writeFileSync(join(out, "observer-plan-binding.json"), JSON.stringify(observerPlan) + "\n");
const args = [
  "--test",
  "--test-reporter=tap",
  "tests/tooling/tsrx-cli-protocol.test.ts",
  "tests/tooling/tsrx-cli-lint-witness.test.ts",
  "tests/tooling/tsrx-build-capture.test.ts",
  "tests/tooling/tsrx-native-cache-retention.test.ts",
  "tests/tooling/tsrx-raw-cache-snapshot.test.ts",
  "tests/tooling/tsrx-native-context.test.ts",
  "tests/tooling/tsrx-native-alias-context.test.ts",
  "tests/tooling/tsrx-control-outcome.test.ts",
  "tests/tooling/tsrx-cache-lifecycle.test.ts",
  "tests/tooling/tsrx-owned-process.test.ts",
  "tests/tooling/tsrx-owned-deadline.test.ts",
  "tests/tooling/tsrx-capture-fallback.test.ts",
  "tests/tooling/tsrx-retained-capture.test.ts",
  "tests/tooling/tsrx-observer-budget.test.ts",
  "tests/tooling/tsrx-archive-rescue.test.ts",
  "tests/tooling/tsrx-archive-read-failure.test.ts",
];
const child = boundedProcess(
  process.execPath,
  args,
  process.cwd(),
  out,
  5 * 60_000,
  { ...process.env, TSRX_PROTOCOL_EVIDENCE: join(out, "utf8-controls") },
  "preflight-wrapper",
);
writeFileSync(join(out, "controller.stdout.bin"), child.stdout);
writeFileSync(join(out, "controller.stderr.bin"), child.stderr);
writeFileSync(
  join(out, "controller.status.json"),
  JSON.stringify({
    args,
    status: child.status,
    signal: child.signal,
    error: child.error,
    originalOutcome: child.nativeOutcomePath,
  }) + "\n",
);
assert.equal(child.error, null);
assert.equal(child.signal, null);
assert.equal(child.status, 0);
const stdout = fatalUtf8(child.stdout);
assert.match(stdout, /^# tests 111$/mu);
assert.match(stdout, /^# pass 111$/mu);
for (const field of ["fail", "cancelled", "skipped"])
  assert.match(stdout, new RegExp(`^# ${field} 0$`, "mu"));
process.stdout.write(stdout);
