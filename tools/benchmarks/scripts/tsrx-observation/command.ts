/** Untimed controller command custody; source/library clocks remain inside their own payload. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { captureProcessWithFiles } from "./retained-process-capture.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import { workDeadlineMs } from "./work-budget.ts";

let sequence = 0;
export function boundedProcess(
  command: string,
  args: string[],
  cwd: string,
  owner: string,
  maxMs = 15 * 60_000,
  suppliedEnv: NodeJS.ProcessEnv = process.env,
  payloadKind: "original-cli" | "preflight-wrapper" = "original-cli",
) {
  const remaining = workDeadlineMs() - Date.now() - 15_000;
  assert(remaining >= 20_000, "command cannot borrow the fixed archive/upload reserve");
  const rawDir = join(owner, "commands", String(sequence++).padStart(5, "0"));
  mkdirSync(rawDir, { recursive: true });
  const env = Object.fromEntries(
    Object.entries(suppliedEnv).filter(
      ([key]) => !key.startsWith("TSRX_OBSERVER_") && !key.startsWith("VIZE_PREFLIGHT_"),
    ),
  );
  if (payloadKind === "preflight-wrapper")
    env.TSRX_OBSERVER_WORK_DEADLINE_MS = String(workDeadlineMs());
  const result = captureProcessWithFiles({
    command: [command, ...args],
    supervisor: [command, ...args],
    cwd,
    env,
    rawDir,
    stdoutFile: join(rawDir, "stdout.bin"),
    stderrFile: join(rawDir, "stderr.bin"),
    observerTimeoutMs: Math.min(maxMs + 20_000, remaining),
    phase: "untimed controller command",
    payloadKind,
  });
  assert.equal(result.status, 0, strictUtf8(result.stderr));
  return result;
}

export function boundedCommand(
  command: string,
  args: string[],
  cwd: string,
  owner: string,
  maxMs?: number,
  env?: NodeJS.ProcessEnv,
): string {
  return strictUtf8(boundedProcess(command, args, cwd, owner, maxMs, env).stdout);
}
