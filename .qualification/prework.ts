/** Shared-deadline watchdog for host work before any retained Vize launch. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { captureDirect, assertCaptureComplete } from "./direct-capture.ts";
import { lifetime, type Lifetime } from "./shipping-budget.ts";
import { SAFE_ENV_KEYS } from "./invoke.ts";

export async function runPrework(options: {
  stage: string;
  command: string;
  args: string[];
  capMs: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  owner?: Lifetime;
  directory?: string;
}) {
  assert(/^[a-z0-9-]+$/u.test(options.stage));
  assert(Number.isSafeInteger(options.capMs) && options.capMs > 0);
  const env = options.env ?? process.env,
    receiptEnv: NodeJS.ProcessEnv = {};
  for (const key of SAFE_ENV_KEYS) if (typeof env[key] === "string") receiptEnv[key] = env[key];
  const owner = options.owner ?? lifetime();
  owner.assertOpen();
  const directory = options.directory ?? path.resolve("evidence/prework", options.stage);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, "scope.json"),
    JSON.stringify(
      {
        stage: options.stage,
        authority:
          "host watchdog only; no timing or native-call credit; real Vize calls are counted only by inner authenticated invocation receipts",
        childEnvironment: "unchanged full host environment; credentials omitted from receipt view",
        receiptEnvironmentKeys: Object.keys(receiptEnv),
        workDeadlineMs: owner.budget.workDeadlineMs,
        hardDeadlineMs: owner.budget.hardDeadlineMs,
      },
      null,
      2,
    ) + "\n",
  );
  const run = await captureDirect({
    binary: options.command,
    args: options.args,
    cwd: options.cwd ?? process.cwd(),
    env,
    receiptEnv,
    directory,
    mode: "direct-native",
    owner,
    capMs: options.capMs,
    graceMs: 60_000,
  });
  assertCaptureComplete(run);
  assert.equal(run.child.status, 0, options.stage);
  owner.assertOpen();
  return run;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [stage, cap, command, ...args] = process.argv.slice(2);
  assert(stage && cap && command);
  const run = await runPrework({ stage, command, args, capMs: Number(cap) * 1000 });
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
}
