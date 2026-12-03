/** Actual public captures first, then thirty-two isolated mounted observations. */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLASSIC_REFERENCE_SHA256,
  classicError,
  classicHash,
  classicModes,
  classicReferencePath,
  classicRuntimeCases,
  compareClassicMode,
  readClassicRuntimeReference,
  validateClassicInputHeader,
  validateClassicPublicPackets,
  type ClassicMode,
} from "../support/jsx-classic-map-runtime-contract.ts";

export const CLASSIC_WORKER_CAP_MS = 30_000;
export const CLASSIC_CLEANUP_RESERVE_MS = 7_000;
const RAW_LIMIT = 128 * 1024 * 1024;
const worker = fileURLToPath(
  new URL("../support/jsx-classic-map-runtime-worker.ts", import.meta.url),
);
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");

/** Shared first-workflow-step hrtime deadline, never a renewed worker budget. */
export function classicWorkerCap(workDeadlineNs: bigint, nowNs = process.hrtime.bigint()) {
  const remaining = Number((workDeadlineNs - nowNs) / 1_000_000n);
  assert(remaining <= 80 * 60_000, "caller cannot replace the original work deadline");
  return Math.max(
    0,
    Math.min(CLASSIC_WORKER_CAP_MS, Math.floor(remaining) - CLASSIC_CLEANUP_RESERVE_MS),
  );
}

async function captureWorker(
  input: string,
  index: number,
  mode: ClassicMode,
  directory: string,
  capMs: number,
  workDeadlineNs: bigint,
) {
  const stdoutPath = path.join(directory, "stdout.bin"),
    stderrPath = path.join(directory, "stderr.bin");
  const stdout = fs.openSync(stdoutPath, "r+"),
    stderr = fs.openSync(stderrPath, "r+");
  const args = [worker, input, String(index), mode, path.join(directory, "observation")];
  let status: number | null = null,
    signal: string | null = null,
    error: unknown = null;
  let closed = false,
    forced: string | null = null,
    pid: number | null = null;
  let timeout: NodeJS.Timeout | undefined,
    kill: NodeJS.Timeout | undefined,
    poll: NodeJS.Timeout | undefined;
  let finishWait: NodeJS.Timeout | undefined;
  let child: ChildProcess | undefined, close: Promise<void> | undefined;
  const failure = (cause: unknown) => {
    const next = classicError(cause);
    error = error === null ? next : { previous: error, next };
  };
  const record = () => ({
    command: { executable: process.execPath, args, cwd: process.cwd(), detached: false },
    pid,
    capMs,
    workDeadlineNs: String(workDeadlineNs),
    status,
    signal,
    error,
    closed,
    forced,
  });
  const rawStatusPath = path.join(directory, "status.json");
  try {
    child = spawn(process.execPath, args, {
      stdio: ["ignore", stdout, stderr],
      detached: false,
    });
    pid = child.pid ?? null;
    close = new Promise<void>((resolve) => {
      child!.once("error", (cause) => {
        failure(cause);
      });
      child!.once("close", (code, received) => {
        status = code;
        signal = received;
        closed = true;
        resolve();
      });
    });
    write(rawStatusPath, record());
    const stop = (reason: string) => {
      if (forced !== null) return;
      forced = reason;
      child!.kill("SIGTERM");
      kill = setTimeout(() => {
        if (!closed) child!.kill("SIGKILL");
      }, 5_000);
      try {
        write(rawStatusPath, record());
      } catch (cause) {
        failure(cause);
      }
    };
    timeout = setTimeout(() => stop("prospective per-mode cap or shared work deadline"), capMs);
    poll = setInterval(() => {
      try {
        if ([stdout, stderr].some((fd) => fs.fstatSync(fd).size > RAW_LIMIT))
          stop("original128MiB raw stream cap");
      } catch (failure) {
        error = classicError(failure);
        stop("raw stream observation failed");
      }
    }, 50);
    await Promise.race([
      close,
      new Promise<void>((resolve) => {
        finishWait = setTimeout(() => {
          if (!closed) {
            child!.kill("SIGKILL");
            forced ??= "worker not closed inside bounded cleanup reserve";
          }
          resolve();
        }, capMs + 6_000);
      }),
    ]);
  } catch (cause) {
    failure(cause);
    if (child && !closed) {
      forced ??= "worker capture failure requires bounded cleanup";
      child.kill("SIGKILL");
      if (close)
        await Promise.race([close, new Promise<void>((resolve) => setTimeout(resolve, 1_000))]);
    }
  } finally {
    clearTimeout(timeout);
    clearTimeout(kill);
    clearInterval(poll);
    clearTimeout(finishWait);
    for (const fd of [stdout, stderr]) {
      try {
        fs.fsyncSync(fd);
      } catch (cause) {
        failure(cause);
      }
      try {
        fs.closeSync(fd);
      } catch (cause) {
        failure(cause);
      }
    }
    // Raw status and byte receipts precede observation parsing and verdicts.
    write(rawStatusPath, record());
    write(path.join(directory, "raw.json"), {
      ...record(),
      stdout: raw(stdoutPath),
      stderr: raw(stderrPath),
    });
  }
  return record();
}
function raw(file: string) {
  const bytes = fs.readFileSync(file);
  return { path: file, bytes: bytes.length, sha256: classicHash(bytes) };
}

export async function runClassicCandidate(
  inputFile: string,
  output: string,
  workDeadlineNs: bigint,
) {
  assert(!fs.existsSync(output), "fresh campaign evidence directory");
  fs.mkdirSync(output, { recursive: true });
  const bytes = fs.readFileSync(inputFile),
    rawInput = path.join(output, "actual-public-packets.raw.json");
  fs.writeFileSync(rawInput, bytes, { flag: "wx" });
  fs.copyFileSync(classicReferencePath, path.join(output, "original-reference.raw.json"));
  const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  validateClassicInputHeader(input);
  const reference = readClassicRuntimeReference(),
    expected = classicRuntimeCases();
  const problems: unknown[] = [];
  try {
    validateClassicPublicPackets(input);
  } catch (error) {
    problems.push(classicError(error));
  }
  write(path.join(output, "public-comparison.json"), {
    publicPackets: input.routes.length,
    expectedPublicPackets: 80,
    problems,
  });
  const plan = reference.cases.flatMap((original, caseIndex) =>
    classicModes.map((mode) => ({
      caseIndex,
      id: original.id,
      mode,
      expectedInput: expected[caseIndex * 5],
      route: input.routes[caseIndex * 5] ?? null,
      original,
      directory: path.join(output, `case-${String(caseIndex).padStart(2, "0")}-${mode}`),
    })),
  );
  // Materialize ALL expected routes, empty raw streams and explicit not-started
  // status before invoking any compiled module. Interruption cannot erase them.
  for (const row of plan) {
    fs.mkdirSync(row.directory);
    fs.writeFileSync(path.join(row.directory, "stdout.bin"), "", { flag: "wx" });
    fs.writeFileSync(path.join(row.directory, "stderr.bin"), "", { flag: "wx" });
    write(path.join(row.directory, "input.json"), row);
    write(path.join(row.directory, "status.json"), {
      state: "NOT_STARTED",
      capMs: null,
      workDeadlineNs: String(workDeadlineNs),
    });
  }
  write(path.join(output, "plan.json"), {
    referenceSha256: CLASSIC_REFERENCE_SHA256,
    expectedPublicPackets: 80,
    expectedModeRoutes: 32,
    expectedPhases: 128,
    workDeadlineNs: String(workDeadlineNs),
    perWorkerCapMs: CLASSIC_WORKER_CAP_MS,
    cleanupReserveMs: CLASSIC_CLEANUP_RESERVE_MS,
    routes: plan,
  });
  const results: unknown[] = [];
  let phases = 0,
    passed = 0,
    ownershipSettled = true;
  for (const row of plan) {
    const capMs = classicWorkerCap(workDeadlineNs);
    if (!ownershipSettled || capMs === 0) {
      const refusal = {
        state: "UNEXECUTED",
        reason: ownershipSettled
          ? "shared work deadline cannot reserve bounded worker finalization"
          : "prior worker not closed; owned group requires controller cleanup",
        capMs: 0,
        workDeadlineNs: String(workDeadlineNs),
        status: null,
        signal: null,
        error: null,
        closed: false,
      };
      write(path.join(row.directory, "status.json"), refusal);
      write(path.join(row.directory, "raw.json"), {
        ...refusal,
        stdout: raw(path.join(row.directory, "stdout.bin")),
        stderr: raw(path.join(row.directory, "stderr.bin")),
      });
      const result = { id: row.id, mode: row.mode, phases: 0, passed: false, refusal };
      results.push(result);
      problems.push(result);
      continue;
    }
    let child: Awaited<ReturnType<typeof captureWorker>>;
    try {
      child = await captureWorker(
        rawInput,
        row.caseIndex,
        row.mode,
        row.directory,
        capMs,
        workDeadlineNs,
      );
    } catch (failure) {
      ownershipSettled = false;
      const error = classicError(failure),
        result = { id: row.id, mode: row.mode, state: "CAPTURE_FAILED", error };
      results.push(result);
      problems.push(result);
      write(path.join(row.directory, "capture-error.json"), result);
      continue;
    }
    ownershipSettled = child.closed;
    let observation: unknown = null,
      error: unknown = null;
    try {
      const file = path.join(row.directory, "observation", "observation.json");
      observation = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file)),
      );
      const value = observation as {
        id: unknown;
        mode: unknown;
        candidate: unknown;
        original: unknown;
        route: unknown;
        actual: unknown[];
        failure: unknown;
      };
      assert(Array.isArray(value.actual));
      phases += value.actual.length;
      assert.equal(value.id, row.id);
      assert.equal(value.mode, row.mode);
      assert.deepEqual(value.candidate, input.candidate);
      assert.deepEqual(value.original, row.original);
      assert.deepEqual(value.route, row.route);
      assert.equal(child.status, 0);
      assert.equal(child.signal, null);
      assert.equal(child.error, null);
      assert.equal(child.forced, null);
      assert(child.closed);
      assert.equal(value.failure, null);
      compareClassicMode(value.actual, row.original, row.mode);
      passed++;
    } catch (failure) {
      error = classicError(failure);
      problems.push({ id: row.id, mode: row.mode, error });
    }
    const result = { id: row.id, mode: row.mode, child, observation, error };
    results.push(result);
    write(path.join(output, "actual-progress.json"), {
      completedModeRoutes: results.length,
      actualPhases: phases,
      passed,
      results,
      problems,
    });
  }
  const receipt = {
    schema: "vize.jsx-classic-map-runtime-receipt/v1",
    candidate: input.candidate,
    inputSha256: classicHash(bytes),
    referenceSha256: CLASSIC_REFERENCE_SHA256,
    publicPackets: input.routes.length,
    expectedPublicPackets: 80,
    modeRoutes: results.length,
    expectedModeRoutes: 32,
    actualPhases: phases,
    expectedPhases: 128,
    passedModeRoutes: passed,
    problems,
    results,
    qualified: problems.length === 0 && phases === 128 && passed === 32,
    performanceQualified: false,
    scope:
      "only actual Native client-VDOM mounted phases; other targets public-packet custody only, no performance or completion claim",
  };
  write(path.join(output, "receipt.json"), receipt);
  return receipt;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output, deadline] = process.argv.slice(2);
  assert(input && output && deadline && /^\d+$/u.test(deadline));
  const receipt = await runClassicCandidate(
    path.resolve(input),
    path.resolve(output),
    BigInt(deadline),
  );
  process.stdout.write(
    JSON.stringify({
      publicPackets: receipt.publicPackets,
      modeRoutes: receipt.modeRoutes,
      actualPhases: receipt.actualPhases,
      qualified: receipt.qualified,
      receipt: path.join(output, "receipt.json"),
    }) + "\n",
  );
  process.exitCode = receipt.qualified ? 0 : 1;
}
