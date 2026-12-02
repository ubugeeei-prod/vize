/** One shared work deadline; GNU timeout owns the payload process group. */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const budget = {
  workSeconds: 1800,
  archiveSeconds: 300,
  termGraceSeconds: 10,
  groupDrainSeconds: 2,
  supervisor: "/usr/bin/timeout",
  processGroup: true,
} as const;
export const budgetControlTests = [
  "a completed payload has a drained own process group before raw hashes are admitted",
  "an exit-zero parent with a live delayed-writing grandchild is incomplete and fails",
  "a timeout with a live grandchild retains actual124 and cannot receive positive credit",
] as const;

export function supervisionPlan(deadline: number, now: number): readonly string[] {
  if (!Number.isSafeInteger(deadline) || !Number.isSafeInteger(now) || now <= 0)
    throw new Error("invalid absolute work deadline");
  const remaining = deadline - now;
  const reserved = (budget.termGraceSeconds + budget.groupDrainSeconds) * 1000;
  if (remaining <= reserved || remaining > budget.workSeconds * 1000)
    throw new Error("shared work budget exhausted or exceeds the frozen thirty minutes");
  return [
    "--signal=TERM",
    `--kill-after=${budget.termGraceSeconds}s`,
    `${(remaining - reserved) / 1000}s`,
  ];
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}

function groupAlive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid || pid === process.ppid)
    throw new Error("invalid owned GNU timeout process group");
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    if (error !== null && typeof error === "object" && "code" in error && error.code === "ESRCH")
      return false;
    throw error;
  }
}

async function finalizeGroup(
  pid: number | undefined,
  deadline: number,
): Promise<{ forcedCleanup: boolean; drained: boolean; termSent: boolean; killSent: boolean }> {
  if (pid === undefined)
    return { forcedCleanup: false, drained: true, termSent: false, killSent: false };
  const alive = groupAlive(pid);
  if (!alive) return { forcedCleanup: false, drained: true, termSent: false, killSent: false };
  const end = Math.min(deadline, Date.now() + budget.groupDrainSeconds * 1000);
  let termSent = false,
    killSent = false;
  if (groupAlive(pid)) {
    try {
      process.kill(-pid, "SIGTERM");
      termSent = true;
    } catch (error) {
      if (groupAlive(pid)) throw error;
    }
  }
  if (Date.now() + 100 < end) await new Promise<void>((resolve) => setTimeout(resolve, 100));
  if (groupAlive(pid)) {
    try {
      process.kill(-pid, "SIGKILL");
      killSent = true;
    } catch (error) {
      if (groupAlive(pid)) throw error;
    }
  }
  while (groupAlive(pid) && Date.now() < end)
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
  return { forcedCleanup: true, drained: !groupAlive(pid), termSent, killSent };
}

export function validateSupervision(value: unknown): void {
  if (
    value === null ||
    typeof value !== "object" ||
    !("exitCode" in value) ||
    value.exitCode !== 0 ||
    !("signal" in value) ||
    value.signal !== null ||
    !("spawnError" in value) ||
    value.spawnError !== null ||
    !("groupFinalization" in value)
  )
    throw new Error("supervised payload failed");
  const group = value.groupFinalization;
  if (
    group === null ||
    typeof group !== "object" ||
    !("forcedCleanup" in group) ||
    group.forcedCleanup !== false ||
    !("drained" in group) ||
    group.drained !== true
  )
    throw new Error(
      "payload process group required cleanup or remains live; raw streams are incomplete",
    );
}

function main(argv: readonly string[]): void {
  const [directory, rawDeadline, executable, ...payload] = argv;
  if (directory === undefined || rawDeadline === undefined || executable === undefined)
    throw new Error("budget helper requires directory, absolute deadline and payload executable");
  const now = Date.now();
  const deadline = Number(rawDeadline);
  writeJson(join(directory, "supervisor-intent.json"), {
    pid: process.pid,
    parentPid: process.ppid,
    supervisorPid: null,
    executable,
    argv: payload,
    deadline,
    startedAtMilliseconds: now,
    budget,
  });
  let supervisorArgs: readonly string[];
  try {
    supervisorArgs = [...supervisionPlan(deadline, now), executable, ...payload];
  } catch (error) {
    writeJson(join(directory, "supervisor-status.json"), {
      exitCode: 124,
      signal: null,
      spawnError: null,
      budgetExhaustedBeforeSpawn: true,
      error: error instanceof Error ? error.message : String(error),
      finishedAtMilliseconds: Date.now(),
    });
    process.exitCode = 124;
    return;
  }
  const child = spawn(budget.supervisor, [...supervisorArgs], { stdio: "inherit" });
  let spawnError: string | null = null;
  child.on("error", (error: Error) => {
    spawnError = error.message;
  });
  child.on("close", (exitCode, signal) => {
    void (async () => {
      const groupFinalization = await finalizeGroup(child.pid, deadline);
      writeJson(join(directory, "supervisor-status.json"), {
        exitCode,
        signal,
        spawnError,
        budgetExhaustedBeforeSpawn: false,
        groupFinalization,
        finishedAtMilliseconds: Date.now(),
      });
      if (signal !== null) process.kill(process.pid, signal);
      else
        process.exitCode =
          groupFinalization.forcedCleanup || !groupFinalization.drained ? 1 : (exitCode ?? 1);
    })().catch((error) => {
      writeJson(join(directory, "supervisor-status.json"), {
        exitCode,
        signal,
        spawnError,
        finalizationError: error instanceof Error ? error.message : String(error),
        groupFinalization: null,
        finishedAtMilliseconds: Date.now(),
      });
      process.exitCode = 1;
    });
  });
  writeJson(join(directory, "supervisor-started.json"), {
    pid: process.pid,
    parentPid: process.ppid,
    supervisorPid: child.pid ?? null,
    executable: budget.supervisor,
    argv: supervisorArgs,
    payload: { executable, argv: payload },
    deadline,
    startedAtMilliseconds: now,
  });
}

const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url)
  main(process.argv.slice(2));
