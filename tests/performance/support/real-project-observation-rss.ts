import assert from "node:assert/strict";
import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const samplerRevision = "7c7308a9e2b265e54cafea00448bd81a06f4546a";
export const samplerSha256 = "4f678d5674206981cb2f8864849d025fc65c03cffa14c8f9a75966da7abaec2b";
export const samplerRelativePath = "tests/performance/support/current-baseline/sample-rss.ts";
export const auditTimeoutMs = 600_000;
export const shutdownBudgetMs = 20_000;
export const samplerDeadlineMs = auditTimeoutMs + shutdownBudgetMs + 1_000 + 3_000;
export type FailureSink = (stage: string, error: unknown) => void;
export interface ProcessAnchor {
  pid: number;
  startTicks: string;
  spawnNs: string;
}
export interface Executable {
  path: string;
  sha256: string;
}
interface Proc {
  pid: number;
  parentPid: number;
  startTicks: string;
  state: string;
  userTicks: string;
  systemTicks: string;
}
interface Member extends Proc {
  rssKiB: number;
  executable: string;
  executableSha256: string;
}
export interface Status {
  code: number | null;
  signal: NodeJS.Signals | null;
}
export interface Sampler {
  child: ChildProcessWithoutNullStreams;
  closed: Promise<Status>;
  anchor: ProcessAnchor;
  samplerAnchor: Proc | null;
  destination: string;
  failures: string[];
  closedBeforeAudit: boolean;
}
export interface RssObservation {
  sampledRootMaxKiB: number;
  sampledTreeMaxKiB: number;
  processesMax: number;
  rawSampleGapsMs: number[];
  rawScanMs: number[];
  rawSha256: string;
  samples: number;
  firstSampleAfterSpawnMs: number;
  identities: Array<{ pid: number; startTicks: string }>;
  limits: string;
}

export function revision(repository: string): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repository, encoding: "utf8" }).trim();
}
export function assertCleanRepository(repository: string): void {
  assert.equal(
    execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd: repository,
      encoding: "utf8",
    }).trim(),
    "",
    "actual source checkout must be unmodified",
  );
}
export function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function sha256(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function integer(value: unknown, minimum = 0): number {
  assert.ok(typeof value === "number" && Number.isSafeInteger(value) && value >= minimum);
  return value;
}
function text(value: unknown): string {
  assert.ok(typeof value === "string");
  return value;
}
function ticks(value: unknown): string {
  const result = text(value);
  assert.match(result, /^\d+$/u);
  return result;
}
function ns(value: unknown): bigint {
  return BigInt(ticks(value));
}
export function readProc(pid: number): Proc {
  const raw = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
  const fields = raw
    .slice(raw.lastIndexOf(")") + 2)
    .trim()
    .split(/\s+/u);
  assert.ok(fields.length > 21);
  return {
    pid,
    state: text(fields[0]),
    parentPid: integer(Number(fields[1])),
    startTicks: ticks(fields[19]),
    userTicks: ticks(fields[11]),
    systemTicks: ticks(fields[12]),
  };
}
function errorText(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return "unprintable observer error";
  }
}
function safely(sink: FailureSink, stage: string, operation: () => void): void {
  try {
    operation();
  } catch (error) {
    sink(stage, error);
  }
}

export function startSampler(options: {
  samplerPath: string;
  anchor: ProcessAnchor;
  output: string;
  auditCompleted: () => boolean;
  failure: FailureSink;
}): Sampler {
  // Any synchronous setup failure is caught by createSession, which still returns its session.
  const destination = path.join(options.output, "rss.jsonl");
  const child = spawn(
    process.execPath,
    [
      options.samplerPath,
      String(options.anchor.pid),
      options.anchor.startTicks,
      destination,
      String(samplerDeadlineMs),
    ],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  const failures: string[] = [];
  const fail: FailureSink = (stage, error) => {
    failures.push(stage + ": " + errorText(error));
    options.failure(stage, error);
  };
  // Register completion/error handlers before reading proc or attaching output writers.
  let owner: Sampler;
  const closed = new Promise<Status>((resolve) => {
    child.once("close", (code, signal) => {
      if (!options.auditCompleted()) {
        owner.closedBeforeAudit = true;
        fail("sampler-premature-close", { code, signal });
      }
      resolve({ code, signal });
    });
  });
  owner = {
    child,
    closed,
    anchor: options.anchor,
    samplerAnchor: null,
    destination,
    failures,
    closedBeforeAudit: false,
  };
  child.on("error", (error) => fail("sampler-process", error));
  child.stdin.on("error", (error) => fail("sampler-stdin", error));
  for (const [stream, name] of [
    [child.stdout, "sampler.stdout"],
    [child.stderr, "sampler.stderr"],
  ] as const) {
    stream.on("error", (error) => fail("sampler-stream", error));
    stream.on("data", (bytes: Buffer) =>
      safely(fail, "sampler-output", () =>
        fs.appendFileSync(path.join(options.output, name), bytes),
      ),
    );
  }
  safely(fail, "sampler-identity", () => {
    assert.ok(child.pid);
    owner.samplerAnchor = readProc(child.pid);
  });
  return owner;
}

export interface CleanupTarget {
  closed: Promise<Status>;
  anchor: Pick<ProcessAnchor, "pid" | "startTicks"> | null;
  stop(): void;
  killSampler(): void;
}
export interface CleanupHooks {
  now(): number;
  wait(closed: Promise<Status>, milliseconds: number): Promise<Status | null>;
  read: typeof readProc;
}
export interface CleanupResult {
  status: Status | null;
  forcedStop: boolean;
  deathConfirmed: boolean;
  cleanupFailed: boolean;
  aliveAfterCleanup: boolean | null;
}
async function waitClosed(closed: Promise<Status>, milliseconds: number): Promise<Status | null> {
  if (milliseconds <= 0) return null;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      closed,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), milliseconds);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
export async function boundedSamplerCleanup(
  target: CleanupTarget,
  failure: FailureSink,
  hooks: CleanupHooks = { now: () => performance.now(), wait: waitClosed, read: readProc },
  startedAt = hooks.now(),
): Promise<CleanupResult> {
  const deadline = startedAt + 3_000;
  let status: Status | null = null;
  safely(failure, "sampler-stop", () => target.stop());
  try {
    status = await hooks.wait(target.closed, Math.max(0, deadline - 1_000 - hooks.now()));
  } catch (error) {
    failure("sampler-close-wait", error);
  }
  const forcedStop = status === null;
  if (forcedStop) {
    failure("sampler-grace-expired", new Error("reserving final 1000ms to confirm sampler death"));
    safely(failure, "sampler-forced-stop", () => target.killSampler());
    try {
      status = await hooks.wait(target.closed, Math.max(0, deadline - hooks.now()));
    } catch (error) {
      failure("sampler-killed-close-wait", error);
    }
  }
  let aliveAfterCleanup: boolean | null = null;
  let inspectionFailed = false;
  if (target.anchor !== null) {
    try {
      const current = hooks.read(target.anchor.pid);
      aliveAfterCleanup = current.startTicks === target.anchor.startTicks && current.state !== "Z";
    } catch (error) {
      if (
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ESRCH")
      )
        aliveAfterCleanup = false;
      else {
        inspectionFailed = true;
        failure("sampler-death-inspection", error);
      }
    }
  }
  const deathConfirmed =
    aliveAfterCleanup === false || (status !== null && aliveAfterCleanup !== true);
  const cleanupFailed = !deathConfirmed || inspectionFailed;
  if (cleanupFailed)
    failure("sampler-cleanup-failed", new Error("sampler death not confirmed within caller bound"));
  return { status, forcedStop, deathConfirmed, cleanupFailed, aliveAfterCleanup };
}
export async function stopSampler(
  owner: Sampler,
  failure: FailureSink,
  startedAt = performance.now(),
): Promise<
  CleanupResult & {
    cpuTicksBeforeStop: { user: string; system: string } | null;
  }
> {
  // Original audit, including shutdown, has already settled before this function is called.
  let cpuTicksBeforeStop: { user: string; system: string } | null = null;
  safely(failure, "sampler-cpu", () => {
    if (owner.samplerAnchor === null) return;
    const current = readProc(owner.samplerAnchor.pid);
    assert.equal(current.startTicks, owner.samplerAnchor.startTicks);
    cpuTicksBeforeStop = { user: current.userTicks, system: current.systemTicks };
  });
  const result = await boundedSamplerCleanup(
    {
      closed: owner.closed,
      anchor: owner.samplerAnchor,
      stop: () => {
        owner.child.stdin.end("stop\n");
      },
      killSampler: () => {
        owner.child.kill("SIGKILL");
      }, // Never target the original server.
    },
    failure,
    undefined,
    startedAt,
  );
  if (result.cleanupFailed) {
    // Failure is explicit above; abandoning handles must never be treated as successful cleanup.
    owner.child.stdin.destroy();
    owner.child.stdout.destroy();
    owner.child.stderr.destroy();
    owner.child.unref();
  }
  return { ...result, cpuTicksBeforeStop };
}

function member(value: unknown): Member {
  const row = record(value);
  return {
    pid: integer(row.pid, 1),
    parentPid: integer(row.parentPid),
    startTicks: ticks(row.startTicks),
    state: text(row.state),
    userTicks: "unobserved",
    systemTicks: "unobserved",
    rssKiB: integer(row.rssKiB, 1),
    executable: text(row.executable),
    executableSha256: text(row.executableSha256),
  };
}
export function assertDistinctExecutables(root: Executable, native: Executable): void {
  assert.notEqual(root.path, native.path, "native pin cannot name the root image");
  assert.notEqual(root.sha256, native.sha256, "native image must differ from the root image");
}
export function auditRssFile(
  owner: Pick<Sampler, "destination" | "anchor">,
  root: Executable,
  native: Executable,
): RssObservation {
  assertDistinctExecutables(root, native);
  const raw = fs.readFileSync(owner.destination, "utf8");
  assert.ok(raw.endsWith("\n"), "complete newline-terminated RSS footer required");
  const rows: unknown[] = raw
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line) as unknown);
  assert.ok(rows.length >= 3);
  const start = record(rows[0]);
  const finish = record(rows.at(-1));
  assert.equal(start.kind, "start");
  assert.equal(start.pid, owner.anchor.pid);
  assert.equal(start.startTicks, owner.anchor.startTicks);
  assert.equal(start.intervalMs, 50);
  assert.equal(start.deadlineMs, samplerDeadlineMs);
  assert.equal(start.clock, "CLOCK_MONOTONIC");
  assert.equal(finish.kind, "finish");
  assert.equal(finish.stopped, true);
  assert.equal(finish.deadlineMs, samplerDeadlineMs);
  assert.equal(finish.failure, null);
  assert.deepEqual(finish.survivorsBeforeForcedCleanup, []);
  let last = ns(start.ns);
  assert.ok(last >= ns(owner.anchor.spawnNs));
  const known = new Map<string, { pid: number; startTicks: string }>();
  const identity = (row: Pick<Proc, "pid" | "startTicks">) => row.pid + "@" + row.startTicks;
  known.set(identity(owner.anchor), owner.anchor);
  let rootSeen = false;
  let nativeSeen = false;
  let firstSample: bigint | undefined;
  let sampledRootMaxKiB = 0;
  let sampledTreeMaxKiB = 0;
  let processesMax = 0;
  const rawSampleGapsMs: number[] = [];
  const rawScanMs: number[] = [];
  for (const value of rows.slice(1, -1)) {
    const row = record(value);
    assert.equal(row.kind, "sample");
    assert.ok(typeof row.scanMs === "number" && Number.isFinite(row.scanMs) && row.scanMs >= 0);
    rawScanMs.push(row.scanMs);
    const timestamp = ns(row.ns);
    assert.ok(timestamp >= last);
    rawSampleGapsMs.push(Number(timestamp - last) / 1e6);
    last = timestamp;
    firstSample ??= timestamp;
    assert.ok(Array.isArray(row.members));
    const members = row.members.map((item: unknown) => member(item));
    const owned = new Map(
      members
        .filter((entry) => known.has(identity(entry)))
        .map((entry) => [entry.pid, entry] as const),
    );
    for (let pass = 0; pass < members.length; pass += 1) {
      for (const entry of members) {
        const parent = owned.get(entry.parentPid);
        if (parent !== undefined && ns(entry.startTicks) >= ns(parent.startTicks))
          owned.set(entry.pid, entry);
      }
    }
    const identities = new Set<string>();
    const pids = new Set<number>();
    let total = 0;
    for (const entry of members) {
      assert.ok(owned.has(entry.pid), "ancestry or previously observed birth identity required");
      const key = identity(entry);
      assert.ok(!identities.has(key) && !pids.has(entry.pid));
      identities.add(key);
      pids.add(entry.pid);
      known.set(key, entry);
      assert.match(entry.executableSha256, /^[0-9a-f]{64}$/u);
      total += entry.rssKiB;
      assert.ok(Number.isSafeInteger(total));
      if (entry.pid === owner.anchor.pid) {
        assert.equal(entry.startTicks, owner.anchor.startTicks);
        assert.equal(entry.executable, root.path);
        assert.equal(entry.executableSha256, root.sha256);
        rootSeen = true;
        sampledRootMaxKiB = Math.max(sampledRootMaxKiB, entry.rssKiB);
      }
      if (
        entry.pid !== owner.anchor.pid &&
        entry.executable === native.path &&
        entry.executableSha256 === native.sha256
      )
        nativeSeen = true;
    }
    sampledTreeMaxKiB = Math.max(sampledTreeMaxKiB, total);
    processesMax = Math.max(processesMax, members.length);
  }
  assert.ok(rootSeen && nativeSeen, "both exact executables require positive real RSS samples");
  assert.ok(firstSample !== undefined && rawSampleGapsMs.length > 0);
  assert.ok(ns(finish.ns) >= last);
  return {
    sampledRootMaxKiB,
    sampledTreeMaxKiB,
    processesMax,
    rawSampleGapsMs,
    rawScanMs,
    samples: rawSampleGapsMs.length,
    rawSha256: sha256(owner.destination),
    firstSampleAfterSpawnMs: Number(firstSample - ns(owner.anchor.spawnNs)) / 1e6,
    identities: [...known.values()],
    limits:
      "50ms sampled RSS sums at raw recorded cadence; missed short-lived actors; not true peak or PSS",
  };
}
export function assertNoSurvivors(
  identities: readonly { pid: number; startTicks: string }[],
  read: typeof readProc = readProc,
): void {
  const failures: unknown[] = [];
  for (const identity of identities) {
    try {
      const current = read(identity.pid);
      if (current.startTicks === identity.startTicks && current.state !== "Z")
        failures.push({
          ...identity,
          failure: "observed process survived original audit shutdown",
        });
    } catch (error) {
      if (
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ESRCH")
      )
        continue;
      failures.push(error);
    }
  }
  assert.equal(failures.length, 0, "known process custody failures: " + JSON.stringify(failures));
}
