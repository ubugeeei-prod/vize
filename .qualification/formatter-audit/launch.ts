/** Own the artifact reader's Node process group within the first fixed clock. */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { captureProcess } from "../../.product-diagnostics/capture-process.ts";
import { auditRequest } from "./worker.ts";

const request = auditRequest();
const workspace = process.env.GITHUB_WORKSPACE;
assert(workspace);
const physical = realpathSync(workspace);
assert(lstatSync(workspace).isDirectory() && !lstatSync(workspace).isSymbolicLink());
const out = join(physical, "formatter-audit-outcomes");
mkdirSync(out);
const worker = join(dirname(fileURLToPath(import.meta.url)), "worker.ts");
const remaining = request.deadlineMs - Date.now();
assert(remaining >= 20, "first-step work deadline reached before reader launch");
writeFileSync(
  join(out, "reader-intent.json"),
  JSON.stringify(
    {
      source: request.source,
      contractSha256: request.approved,
      command: { executable: process.execPath, args: ["--max-old-space-size=2048", worker] },
      workDeadlineMs: request.deadlineMs,
      remainingAtIntentMs: remaining,
      kernelVariant: "12d captureProcess with optional first-step absoluteDeadlineMs",
      timeoutIncludesCleanupReserve: true,
      productInvocation: false,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx", mode: 0o600 },
);
const result = await captureProcess(process.execPath, ["--max-old-space-size=2048", worker], {
  cwd: physical,
  env: { ...process.env, AUDIT_OUTPUT: out },
  timeout: request.contract.limits.workMinutes * 60_000,
  absoluteDeadlineMs: request.deadlineMs,
  stdout: join(out, "reader.stdout"),
  stderr: join(out, "reader.stderr"),
});
writeFileSync(join(out, "reader-process.json"), JSON.stringify(result, null, 2) + "\n", {
  flag: "wx",
  mode: 0o600,
});
assert(
  result.status === 0 &&
    result.signal === null &&
    result.error === null &&
    result.cleanup.confirmed &&
    !result.cleanup.residualAtClose &&
    !result.cleanup.killAttempted,
  "artifact reader did not reach clean actual completion",
);
