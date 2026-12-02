/** Synthetic metadata only: no process launch, ELF execution, or actual source/correctness gate. */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Observation } from "./cache-campaign-invocation.ts";
import { sha } from "./cache-campaign-schema.ts";
import { PAYLOAD_CLOCK, type GuardianRequest } from "./retained-process-guardian.ts";
import {
  PAYLOAD_CLOCK_ID,
  type DirectProcessOutcome,
  type GroupResult,
} from "./owned-process-group.ts";

export type SyntheticGuardianRow = Pick<
  Observation,
  | "rawDir"
  | "kind"
  | "phase"
  | "command"
  | "supervisor"
  | "cwdPhysical"
  | "environment"
  | "stdoutFile"
  | "exitCode"
  | "signal"
  | "error"
  | "elapsedNs"
  | "maxRssBytes"
  | "nativeOutcomePath"
  | "processCapturePath"
  | "guardianResultPath"
  | "guardianLauncherPath"
>;
export function writeSyntheticGuardian(
  row: SyntheticGuardianRow,
  index: number,
  overrides?: { payloadKind: GuardianRequest["payloadKind"]; phase: string },
): void {
  const path = (name: string): string => join(row.rawDir, name);
  const save = (name: string, value: unknown): void =>
    writeFileSync(path(name), JSON.stringify(value));
  row.nativeOutcomePath = path("native-outcome.json");
  row.processCapturePath = path("process-capture.json");
  row.guardianResultPath = path("guardian-group-result.json");
  row.guardianLauncherPath = path("guardian-launcher.json");
  const rssFile = row.kind === "primary" && row.phase === "rss" ? path("gnu-time.txt") : null;
  const request: GuardianRequest = {
    schema: 1,
    payloadKind: overrides?.payloadKind ?? "original-cli",
    phase: overrides?.phase ?? basename(row.rawDir),
    command: row.command,
    supervisor: row.supervisor,
    cwd: row.cwdPhysical,
    env: row.environment,
    stdoutFile: row.stdoutFile,
    stderrFile: path("stderr.txt"),
    rssFile,
    nativeOutcomePath: row.nativeOutcomePath,
    groupResultPath: row.guardianResultPath,
    spawnedPath: path("payload-spawn.json"),
    payloadBudgetMs: 130000,
    parentObserverMs: 140000,
    workDeadlineMs: Number(process.env.CANON_KEY_WORK_DEADLINE_MS),
  };
  const direct: DirectProcessOutcome = {
    status: row.exitCode,
    signal: row.signal,
    error: row.error,
    nativeError: null,
    directClosed: true,
    pid: 1000 + index,
    elapsedNs: row.elapsedNs,
    clockId: PAYLOAD_CLOCK_ID,
    residualAtClose: false,
  };
  const native = {
    schema: 1,
    payloadKind: request.payloadKind,
    phase: request.phase,
    command: row.command,
    supervisor: row.supervisor,
    cwd: row.cwdPhysical,
    environment: row.environment,
    observerTimeoutMs: 140000,
    payloadBudgetMs: 130000,
    workDeadlineMs: request.workDeadlineMs,
    ...direct,
    clock: PAYLOAD_CLOCK,
    stdoutFile: row.stdoutFile,
    stderrFile: request.stderrFile,
    rssFile,
    rawFileDescriptors: true,
  };
  const group: GroupResult = {
    ...direct,
    timeoutMs: 130000,
    executionTimeoutMs: 128000,
    cleanupReserveMs: 2000,
    finalization: { residualAtClose: false, killAttempted: false, confirmed: true, error: null },
    hookErrors: { onSpawn: null, onDirectClose: null },
  };
  const retainedGroup = { schema: 1, ...group, clock: PAYLOAD_CLOCK };
  const launcher = [
    process.execPath,
    fileURLToPath(new URL("./retained-process-guardian.ts", import.meta.url)),
    path("guardian-request.json"),
  ];
  const env: NodeJS.ProcessEnv = {
    LANG: "C",
    LC_ALL: "C",
    PATH: row.environment.PATH,
    HOME: row.environment.HOME,
  };
  save("guardian-request.json", request);
  save("native-outcome.json", native);
  save("guardian-group-result.json", retainedGroup);
  save("payload-spawn.json", {
    schema: 1,
    pid: direct.pid,
    processGroupId: direct.pid,
    dedicated: true,
  });
  save("guardian-launcher.json", {
    schema: 1,
    command: launcher,
    environment: env,
    observerTimeoutMs: 140000,
    parentElapsedNs: row.elapsedNs + 100000,
    status: 0,
    signal: null,
    error: null,
    stdoutFile: path("guardian-stdout.bin"),
    stderrFile: path("guardian-stderr.bin"),
    clock: PAYLOAD_CLOCK,
  });
  writeFileSync(path("guardian-stdout.bin"), "");
  writeFileSync(path("guardian-stderr.bin"), "");
  save("launch-intent.json", {
    ...request,
    guardianLauncher: launcher,
    guardianEnvironment: env,
    startupReserveMs: 10000,
    clock: PAYLOAD_CLOCK,
  });
  const stdout = readFileSync(row.stdoutFile),
    stderr = readFileSync(request.stderrFile);
  const rss =
    rssFile === null
      ? null
      : {
          path: rssFile,
          bytes: readFileSync(rssFile).length,
          sha256: sha(readFileSync(rssFile)),
          maxRssBytes: row.maxRssBytes,
        };
  if (rss) save("rss-capture.json", rss);
  save("process-capture.json", {
    ...native,
    guardianLauncherPath: row.guardianLauncherPath,
    guardianResultPath: row.guardianResultPath,
    group: retainedGroup,
    stdout: { path: row.stdoutFile, bytes: stdout.length, sha256: sha(stdout) },
    stderr: { path: request.stderrFile, bytes: stderr.length, sha256: sha(stderr) },
    rss,
  });
}

export function syntheticGuardianExpected(
  row: Observation,
): import("./verify-guardian-custody.ts").GuardianCustodyExpected {
  if (
    !row.nativeOutcomePath ||
    !row.processCapturePath ||
    !row.guardianResultPath ||
    !row.guardianLauncherPath
  )
    throw new Error("synthetic guardian records must exist first");
  const memory = row.kind === "primary" && row.phase === "rss";
  return {
    rawDir: row.rawDir,
    phase: basename(row.rawDir),
    payloadKind: "original-cli",
    command: row.command,
    supervisor: row.supervisor,
    cwd: row.cwdPhysical,
    environment: row.environment,
    stdoutFile: row.stdoutFile,
    stderrFile: join(row.rawDir, "stderr.txt"),
    rssFile: memory ? join(row.rawDir, "gnu-time.txt") : null,
    stdoutSha256: row.stdoutSha256,
    stderrSha256: row.stderrSha256,
    status: row.exitCode,
    signal: row.signal,
    error: row.error,
    elapsedNs: row.elapsedNs,
    ...(memory ? { maxRssBytes: row.maxRssBytes } : {}),
    nativeOutcomePath: row.nativeOutcomePath,
    processCapturePath: row.processCapturePath,
    guardianResultPath: row.guardianResultPath,
    guardianLauncherPath: row.guardianLauncherPath,
  };
}
