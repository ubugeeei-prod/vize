/** Static guardian: original payload environment, owned group, immutable direct-close clock. */
import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { object, strings } from "./schema.ts";
import {
  PAYLOAD_CLOCK_ID,
  runOwnedProcess,
  type DirectProcessOutcome,
} from "./owned-process-group.ts";

export const PAYLOAD_CLOCK = {
  id: PAYLOAD_CLOCK_ID,
  unit: "nanoseconds",
  source: "process.hrtime.bigint",
  start: "immediately before guardian payload spawn call",
  end: "entry to first direct-child close callback before group probe or persistence hook",
  excludes: [
    "guardian startup",
    "direct-close persistence hook",
    "group finalization",
    "raw-buffer reads",
    "cache snapshots",
  ],
  onSpawnHookInsideInterval: true,
} as const;
export interface GuardianRequest {
  schema: 1;
  payloadKind: "original-cli" | "preflight-wrapper";
  phase: string;
  command: string[];
  supervisor: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdoutFile: string;
  stderrFile: string;
  rssFile: string | null;
  nativeOutcomePath: string;
  groupResultPath: string;
  spawnedPath: string;
  payloadBudgetMs: number;
  parentObserverMs: number;
  workDeadlineMs: number;
}
function save(path: string, value: unknown): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function request(path: string): GuardianRequest {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  object(value, "guardian request missing");
  assert.equal(value.schema, 1);
  assert(value.payloadKind === "original-cli" || value.payloadKind === "preflight-wrapper");
  for (const field of [
    "phase",
    "cwd",
    "stdoutFile",
    "stderrFile",
    "nativeOutcomePath",
    "groupResultPath",
    "spawnedPath",
  ])
    assert(typeof value[field] === "string");
  assert(value.rssFile === null || typeof value.rssFile === "string");
  strings(value.command, "payload command missing");
  strings(value.supervisor, "payload supervisor missing");
  object(value.env, "original payload environment missing");
  const payloadEnv = value.env;
  assert(Object.values(value.env).every((entry) => typeof entry === "string"));
  assert(
    !Object.keys(value.env).some(
      (name) =>
        (name.startsWith("TSRX_OBSERVER_") &&
          !(
            value.payloadKind === "preflight-wrapper" &&
            name === "TSRX_OBSERVER_WORK_DEADLINE_MS" &&
            payloadEnv[name] === String(value.workDeadlineMs)
          )) ||
        (value.payloadKind !== "preflight-wrapper" && name.startsWith("VIZE_PREFLIGHT_")),
    ),
    "observer deadline/control variables cannot enter payload env",
  );
  for (const field of ["payloadBudgetMs", "parentObserverMs", "workDeadlineMs"])
    assert(Number.isSafeInteger(value[field]) && Number(value[field]) > 0);
  return value as unknown as GuardianRequest;
}
async function main(): Promise<void> {
  const path = process.argv[2];
  assert(path);
  const options = request(path);
  const fds: number[] = [];
  try {
    const stdoutFd = openSync(options.stdoutFile, "wx", 0o600);
    fds.push(stdoutFd);
    const stderrFd = openSync(options.stderrFile, "wx", 0o600);
    fds.push(stderrFd);
    if (options.rssFile) fds.push(openSync(options.rssFile, "wx", 0o600));
    let recorded = false;
    const direct = (outcome: Readonly<DirectProcessOutcome>): void => {
      save(options.nativeOutcomePath, {
        schema: 1,
        qualified: false,
        payloadKind: options.payloadKind,
        phase: options.phase,
        command: options.command,
        supervisor: options.supervisor,
        cwd: options.cwd,
        environment: options.env,
        observerTimeoutMs: options.parentObserverMs,
        payloadBudgetMs: options.payloadBudgetMs,
        workDeadlineMs: options.workDeadlineMs,
        ...outcome,
        clock: PAYLOAD_CLOCK,
        stdoutFile: options.stdoutFile,
        stderrFile: options.stderrFile,
        rssFile: options.rssFile,
        rawFileDescriptors: true,
      });
      recorded = true;
    };
    const result = await runOwnedProcess(options.supervisor[0]!, options.supervisor.slice(1), {
      cwd: options.cwd,
      env: options.env,
      timeoutMs: options.payloadBudgetMs,
      stdoutFd,
      stderrFd,
      onSpawn: (pid) =>
        save(options.spawnedPath, { schema: 1, pid, processGroupId: pid, dedicated: true }),
      onDirectClose: direct,
    });
    if (!recorded && !result.directClosed && !existsSync(options.nativeOutcomePath))
      direct({
        status: result.status,
        signal: result.signal,
        error: result.error,
        nativeError: result.nativeError,
        directClosed: false,
        pid: result.pid,
        elapsedNs: null,
        clockId: PAYLOAD_CLOCK_ID,
        residualAtClose: result.finalization.residualAtClose,
      });
    for (const fd of fds) fsyncSync(fd);
    save(options.groupResultPath, { schema: 1, ...result, clock: PAYLOAD_CLOCK });
    process.exitCode =
      result.error === null &&
      result.directClosed &&
      result.finalization.confirmed &&
      result.finalization.residualAtClose === false
        ? 0
        : 2;
  } finally {
    for (const fd of fds) closeSync(fd);
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
