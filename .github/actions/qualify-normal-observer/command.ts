/** Direct FD command capture. Transport admission is separate from payload exit/JSON admission. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { digest, durableJson } from "./budget.ts";
import type { ObserverBudget } from "./budget.ts";
import { runOwnedProcess } from "./owned-process-group.ts";
import type { DirectProcessOutcome, GroupResult } from "./owned-process-group.ts";
export interface CommandOptions {
  command: [string, ...string[]];
  cwd: string;
  env: NodeJS.ProcessEnv;
  rawDirectory: string;
  stdoutFile?: string;
  stderrFile?: string;
  budget: ObserverBudget;
  phase: "work" | "capture" | "archive";
  maximumPayloadMs: number;
}
export interface CommandCapture {
  command: string[];
  rawDirectory: string;
  stdoutFile: string;
  stderrFile: string;
  direct: DirectProcessOutcome | null;
  group: GroupResult | null;
  captureIssues: string[];
  completedAtMs: number;
}
export function commandDeadline(budget: ObserverBudget, phase: CommandOptions["phase"]): number {
  return phase === "work"
    ? budget.workDeadlineMs
    : phase === "capture"
      ? budget.captureDeadlineMs
      : budget.archiveDeadlineMs;
}
function inArtifactRoots(file: string, budget: ObserverBudget): void {
  const absolute = path.resolve(file);
  assert.ok(
    [budget.roots.budget, budget.roots.build, budget.roots.preflight, budget.roots.upload].some(
      (root) => absolute === root || absolute.startsWith(root + path.sep),
    ),
    "fixed observer artifact path required",
  );
}
export async function captureCommand(options: CommandOptions): Promise<CommandCapture> {
  const deadline = commandDeadline(options.budget, options.phase),
    now = Date.now();
  assert.ok(Number.isSafeInteger(options.maximumPayloadMs) && options.maximumPayloadMs >= 20);
  assert.ok(
    now + options.maximumPayloadMs + 2100 < deadline,
    "complete declared payload window must fit before capture/archive reserve",
  );
  inArtifactRoots(options.rawDirectory, options.budget);
  fs.mkdirSync(options.rawDirectory, { recursive: true });
  const stdoutFile = options.stdoutFile ?? path.join(options.rawDirectory, "stdout.raw");
  const stderrFile = options.stderrFile ?? path.join(options.rawDirectory, "stderr.raw");
  inArtifactRoots(stdoutFile, options.budget);
  inArtifactRoots(stderrFile, options.budget);
  // Invert the unchanged kernel's min(2000,floor(total/4)) reserve exactly.
  const timeoutMs =
    options.maximumPayloadMs + Math.min(2000, Math.floor(options.maximumPayloadMs / 3));
  const outcome: CommandCapture = {
    command: [...options.command],
    rawDirectory: options.rawDirectory,
    stdoutFile,
    stderrFile,
    direct: null,
    group: null,
    captureIssues: [],
    completedAtMs: 0,
  };
  durableJson(path.join(options.rawDirectory, "intent.json"), {
    command: options.command,
    cwd: options.cwd,
    phase: options.phase,
    deadline,
    timeoutMs,
    maximumPayloadMs: options.maximumPayloadMs,
    startedAtMs: now,
    parentPid: process.pid,
    environmentKeys: Object.keys(options.env).sort(),
    homePreserved: options.env.HOME === process.env.HOME,
    stdoutFile,
    stderrFile,
    rawFileDescriptors: true,
    clock:
      "diagnostic-only: node-hrtime-before-payload-spawn-to-direct-close-v1; PIDwrite+fsync inside; startup/drain/read outside",
  });
  const descriptors: number[] = [];
  try {
    const stdoutFd = fs.openSync(stdoutFile, "wx", 0o600);
    descriptors.push(stdoutFd);
    const stderrFd = fs.openSync(stderrFile, "wx", 0o600);
    descriptors.push(stderrFd);
    assert.ok(
      Date.now() + options.maximumPayloadMs + 2100 < deadline,
      "complete payload window must still fit immediately before spawn",
    );
    outcome.group = await runOwnedProcess(options.command[0], options.command.slice(1), {
      cwd: options.cwd,
      env: options.env,
      timeoutMs,
      stdoutFd,
      stderrFd,
      onSpawn: (pid) =>
        durableJson(path.join(options.rawDirectory, "spawn.json"), {
          pid,
          processGroupId: pid,
          parentPid: process.pid,
          dedicated: true,
          command: options.command,
          deadline,
        }),
      onDirectClose: (direct) => {
        outcome.direct = { ...direct };
        durableJson(path.join(options.rawDirectory, "direct-status.json"), direct);
      },
    });
    assert.equal(
      outcome.group.executionTimeoutMs,
      options.maximumPayloadMs,
      "declared payload maximum is exact",
    );
    if (outcome.direct === null) {
      const group = outcome.group;
      outcome.direct = {
        status: group.status,
        signal: group.signal,
        error: group.error,
        nativeError: group.nativeError,
        directClosed: group.directClosed,
        pid: group.pid,
        elapsedNs: group.elapsedNs,
        clockId: group.clockId,
        residualAtClose: group.residualAtClose,
      };
      durableJson(path.join(options.rawDirectory, "direct-status.json"), outcome.direct);
    }
    durableJson(path.join(options.rawDirectory, "group-status.json"), outcome.group);
  } catch (error: unknown) {
    outcome.captureIssues.push(error instanceof Error ? error.message : String(error));
    durableJson(path.join(options.rawDirectory, "capture-failure.json"), {
      error: error instanceof Error ? error.stack : String(error),
      direct: outcome.direct,
      group: outcome.group,
    });
  } finally {
    for (const descriptor of descriptors) {
      try {
        fs.fsyncSync(descriptor);
      } catch (error: unknown) {
        outcome.captureIssues.push(String(error));
      }
      try {
        fs.closeSync(descriptor);
      } catch (error: unknown) {
        outcome.captureIssues.push(String(error));
      }
    }
  }
  outcome.completedAtMs = Date.now();
  durableJson(path.join(options.rawDirectory, "capture-status.json"), outcome);
  const streams: Record<string, unknown> = {};
  for (const [label, file] of [
    ["stdout", stdoutFile],
    ["stderr", stderrFile],
  ] as const) {
    try {
      const bytes = fs.readFileSync(file);
      streams[label] = { file, bytes: bytes.length, sha256: digest(bytes) };
    } catch (error: unknown) {
      streams[label] = { file, error: String(error) };
      outcome.captureIssues.push(`${label}: ${String(error)}`);
    }
  }
  durableJson(path.join(options.rawDirectory, "streams.json"), streams);
  durableJson(path.join(options.rawDirectory, "capture-final-status.json"), outcome);
  return outcome;
}
export function requireTransport(
  outcome: CommandCapture,
): asserts outcome is CommandCapture & { direct: DirectProcessOutcome; group: GroupResult } {
  assert.deepEqual(outcome.captureIssues, []);
  assert.ok(outcome.direct && outcome.group, "actual direct and group outcomes required");
  assert.equal(outcome.group.error, null);
  assert.equal(outcome.group.nativeError, null);
  assert.equal(outcome.group.directClosed, true);
  assert.equal(outcome.group.residualAtClose, false);
  assert.equal(outcome.group.finalization.confirmed, true);
  assert.equal(outcome.group.finalization.killAttempted, false);
  assert.equal(outcome.group.finalization.error, null);
  assert.deepEqual(outcome.group.hookErrors, { onSpawn: null, onDirectClose: null });
}
