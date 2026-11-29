import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isMainThread, parentPort, threadId, Worker, workerData } from "node:worker_threads";
import {
  discoverChild,
  existingChildren,
  sampleChild,
  schedulerCapability,
} from "./vue-tsc-process-facts.ts";
import type { ExpectedChild, Identity } from "./vue-tsc-process-facts.ts";

export const observerLimits = Object.freeze({
  frames: 64,
  frameBytes: 32_768,
  sampleBytes: 2_097_152,
  intervalMs: 1000,
  discoveryMs: 20,
  discoveryFastMs: 1000,
  readyMs: 1000,
  stopMs: 1000,
  budgetMs: 61_000,
} as const);
type Config = ExpectedChild & {
  output: string;
  captureRoot: string;
  captureName: string;
  sourceRevision?: string;
  runId?: string;
  runAttempt?: string;
};
type Summary = {
  schema: "vize.vue-tsc.observer";
  version: 1;
  invocationId: string;
  availability: "sampled" | "UNKNOWN";
  gap?: string;
  retainedFrames?: number;
  spawnCallEnteredNs?: string;
  spawnCallReturnedNs?: string;
  elapsedNs?: string;
  spawnCallEnteredWallMs?: string;
  spawnCallReturnedWallMs?: string;
  observerReadyWaitNs?: string;
  observerStopWaitNs?: string;
};
type Observation = { start: () => void; finish: (pid: number) => Summary };
type Request = {
  config: Config;
  invocationId: string;
  state: SharedArrayBuffer;
  times: SharedArrayBuffer;
  procRoot: string;
};
// state[0]: setup=0, ready=1, running=2, stopped=3, done=4, unavailable=-1.
// The real provider always remains the caller's unchanged spawnSync child.

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "UNKNOWN";
}

function waitFor(state: Int32Array, desired: number, budget: number): boolean {
  const deadline = performance.now() + budget;
  for (;;) {
    const current = Atomics.load(state, 0);
    if (current === desired || (desired === 2 && current === 3)) return true;
    if (current === -1 || performance.now() >= deadline) return false;
    Atomics.wait(state, 0, current, Math.max(1, deadline - performance.now()));
  }
}

export function createVueTscProcessObserver(procRoot = "/proc") {
  let worker: Worker | undefined;
  let failure: string | undefined;
  const active = new Set<Int32Array>();
  return {
    begin(config: Config): Observation {
      const readyStarted = process.hrtime.bigint();
      const invocationId = randomUUID();
      const state = new Int32Array(new SharedArrayBuffer(4 * Int32Array.BYTES_PER_ELEMENT));
      const times = new BigInt64Array(new SharedArrayBuffer(4 * BigInt64Array.BYTES_PER_ELEMENT));
      let gap = failure;
      try {
        if (gap) throw new Error(gap);
        if (active.size) throw new Error("ConcurrentObserverInvocation");
        if (
          !fs.realpathSync(config.output).startsWith(fs.realpathSync(config.captureRoot) + path.sep)
        )
          throw new Error("ObserverOutputOutsideCaptureRoot");
        if (!worker) {
          worker = new Worker(new URL(import.meta.url), { workerData: { vueTscObserver: true } });
          worker.on("error", (error: Error) => {
            failure = errorText(error);
            for (const pending of active) {
              Atomics.store(pending, 0, -1);
              Atomics.notify(pending, 0);
            }
          });
          worker.on("exit", (code) => {
            failure ??= `ObserverExited:${code}`;
          });
          worker.unref();
        }
        active.add(state);
        worker.postMessage({
          config,
          invocationId,
          state: state.buffer,
          times: times.buffer,
          procRoot,
        } satisfies Request);
        if (!waitFor(state, 1, observerLimits.readyMs)) throw new Error("ObserverNotReady");
      } catch (error) {
        gap = errorText(error);
      }
      const readyWait = process.hrtime.bigint() - readyStarted;
      return {
        start() {
          times[0] = process.hrtime.bigint();
          times[2] = BigInt(Date.now());
          if (!gap) {
            Atomics.store(state, 0, 2);
            Atomics.notify(state, 0);
          }
        },
        finish(pid) {
          const stopStarted = process.hrtime.bigint();
          times[1] = process.hrtime.bigint();
          times[3] = BigInt(Date.now());
          try {
            Atomics.store(state, 1, pid);
            if (!gap) {
              Atomics.store(state, 0, 3);
              Atomics.notify(state, 0);
              if (!waitFor(state, 4, observerLimits.stopMs)) gap = "ObserverStopUnacknowledged";
            }
          } catch (error) {
            gap = errorText(error);
          } finally {
            active.delete(state);
          }
          return {
            schema: "vize.vue-tsc.observer",
            version: 1,
            invocationId,
            availability: !gap && Atomics.load(state, 2) === 1 ? "sampled" : "UNKNOWN",
            gap: gap ?? (Atomics.load(state, 2) === 1 ? undefined : "NoBoundLiveSample"),
            retainedFrames: Atomics.load(state, 3),
            spawnCallEnteredNs: String(times[0]),
            spawnCallReturnedNs: String(times[1]),
            elapsedNs: times[0] ? String(times[1] - times[0]) : undefined,
            spawnCallEnteredWallMs: String(times[2]),
            spawnCallReturnedWallMs: String(times[3]),
            observerReadyWaitNs: String(readyWait),
            observerStopWaitNs: String(process.hrtime.bigint() - stopStarted),
          };
        },
      };
    },
    async close() {
      if (worker) await worker.terminate();
    },
  };
}

let shared: ReturnType<typeof createVueTscProcessObserver> | undefined;

/** One monitor per loaded module; observer failure never changes checker acceptance. */
export function beginVueTscProcessObservation(config: Config): Observation {
  try {
    return (shared ??= createVueTscProcessObserver()).begin(config);
  } catch (error) {
    const summary: Summary = {
      schema: "vize.vue-tsc.observer",
      version: 1,
      invocationId: randomUUID(),
      availability: "UNKNOWN",
      gap: errorText(error),
    };
    return { start() {}, finish: () => summary };
  }
}

function writeAtomic(filename: string, contents: string): void {
  const pending = filename + ".pending";
  try {
    fs.writeFileSync(pending, contents);
    fs.renameSync(pending, filename);
  } finally {
    try {
      fs.rmSync(pending, { force: true });
    } catch {
      /* explicit writer gap at caller */
    }
  }
}

export function retainProcFrame(frames: string[], frame: string) {
  if (Buffer.byteLength(frame) > observerLimits.frameBytes) return { accepted: false, dropped: 1 };
  frames.push(frame);
  if (frames.length > observerLimits.frames) {
    frames.splice(1, 1);
    return { accepted: true, dropped: 1 };
  }
  return { accepted: true, dropped: 0 };
}

function observe(request: Request): void {
  const { config, invocationId, procRoot } = request;
  const state = new Int32Array(request.state);
  const times = new BigInt64Array(request.times);
  const gaps: string[] = [];
  const frames: string[] = [];
  let observed = 0;
  let dropped = 0;
  let target: Identity | undefined;
  let ambiguous = false;
  let discoveryGaps = 0;
  let partialFrames = 0;
  let baseline: ReturnType<typeof existingChildren> | undefined;
  const cpuStarted =
    typeof process.threadCpuUsage === "function" ? process.threadCpuUsage() : undefined;
  const observerCpu = () => {
    try {
      return cpuStarted
        ? process.threadCpuUsage(cpuStarted)
        : { unavailable: "ThreadCpuUsageUnavailable" };
    } catch (error) {
      return { unavailable: errorText(error) };
    }
  };
  const lifecycleFile = path.join(config.output, "vue-tsc-lifecycle.json");
  const samplesFile = path.join(config.output, "vue-tsc-proc-samples.jsonl");
  const writeLifecycle = (phase: string) =>
    writeAtomic(
      lifecycleFile,
      JSON.stringify(
        {
          schema: "vize.vue-tsc.lifecycle",
          scope: "named-reference-vue-tsc",
          version: 1,
          invocationId,
          captureName: config.captureName,
          observerThreadId: threadId,
          observerThreadCpuUsageMicros: observerCpu(),
          sourceRevision: config.sourceRevision,
          runId: config.runId,
          runAttempt: config.runAttempt,
          expected: {
            parent: config.parent,
            executable: config.executable,
            argv: config.argv,
            cwd: config.cwd,
          },
          phase,
          spawnCallEnteredNs: times[0] ? String(times[0]) : null,
          spawnCallReturnedNs: times[1] ? String(times[1]) : null,
          spawnCallEnteredWallMs: times[2] ? String(times[2]) : null,
          spawnCallReturnedWallMs: times[3] ? String(times[3]) : null,
          elapsedNs: times[1] && times[0] ? String(times[1] - times[0]) : null,
          timeoutMs: 60_000,
          resultPid: Atomics.load(state, 1) || null,
          target: target ?? null,
          pidReconciled: Boolean(target && target.pid === Atomics.load(state, 1)),
          sampledResourceUsage: Atomics.load(state, 2) === 1,
          schedulerCapability: schedulerCapability(procRoot),
          terminalWait4Rusage: null,
          killIssuedAt: null,
          unavailableExactEvents: [
            "spawnSync does not expose wait4 rusage or the kill-issuance instant",
          ],
          limits: observerLimits,
          retainedFrames: frames.length,
          observedFrames: observed,
          droppedFrames: dropped,
          sampleBytes: frames.reduce((sum, frame) => sum + Buffer.byteLength(frame), 0),
          discoveryGaps,
          partialFrames,
          continuousObservation: false,
          retainedFrameSequenceComplete:
            phase === "observer-finished" &&
            frames.length > 0 &&
            dropped === 0 &&
            !gaps.length &&
            !discoveryGaps &&
            !partialFrames,
          gaps,
        },
        null,
        2,
      ) + "\n",
    );
  try {
    // Remove only this invocation's two observer files, never other evidence.
    fs.rmSync(samplesFile, { force: true });
    fs.rmSync(lifecycleFile, { force: true });
    try {
      baseline = existingChildren(procRoot, config.parent);
    } catch (error) {
      gaps.push(`BaselineUnavailable:${errorText(error)}`);
    }
    if (baseline && !baseline.complete) gaps.push("BaselineIncomplete");
    writeLifecycle("observer-ready");
    Atomics.store(state, 0, 1);
    Atomics.notify(state, 0);
    if (!waitFor(state, 2, observerLimits.readyMs)) throw new Error("InvocationStartUnobserved");
    const deadline = performance.now() + observerLimits.budgetMs;
    const fastDiscoveryUntil = performance.now() + observerLimits.discoveryFastMs;
    let nextSample = 0;
    while (Atomics.load(state, 0) === 2 && performance.now() < deadline) {
      if (!target && !ambiguous && baseline?.complete) {
        const discovery = discoverChild(procRoot, config, baseline.identities);
        discoveryGaps += discovery.gaps;
        if (discovery.truncated && !gaps.includes("DiscoveryTaskLimit"))
          gaps.push("DiscoveryTaskLimit");
        if (discovery.matches.length > 1) {
          ambiguous = true;
          gaps.push("AmbiguousDirectChild");
        } else target = discovery.matches[0];
      }
      if (target && performance.now() >= nextSample) {
        const started = process.hrtime.bigint();
        const facts = sampleChild(procRoot, target, config);
        if (!facts.verified || facts.gaps.length || facts.truncated) partialFrames++;
        const finished = process.hrtime.bigint();
        const liveAtSampleEntry =
          facts.verified &&
          facts.nodes.some(
            (node) => node.identity.pid === target!.pid && !/^[ZXx]$/u.test(node.stat.state),
          );
        const frame =
          JSON.stringify({
            invocationId,
            sequence: observed++,
            observedStartNs: String(started),
            observedFinishNs: String(finished),
            beforeConservativeTimeoutBoundary: finished < times[0] + 60_000_000_000n,
            liveAtSampleEntry,
            target,
            ...facts,
          }) + "\n";
        const retention = retainProcFrame(frames, frame);
        dropped += retention.dropped;
        if (retention.accepted) {
          writeAtomic(samplesFile, frames.join(""));
        } else if (!gaps.includes("FrameByteLimit")) gaps.push("FrameByteLimit");
        nextSample = performance.now() + observerLimits.intervalMs;
      }
      const delay =
        target || !baseline?.complete || ambiguous || performance.now() >= fastDiscoveryUntil
          ? observerLimits.intervalMs
          : observerLimits.discoveryMs;
      Atomics.wait(state, 0, 2, delay);
    }
    if (Atomics.load(state, 0) !== 3) gaps.push("ObserverBudgetEndedWithoutCallReturn");
    if (!target) gaps.push("DirectChildUnobserved");
    if (target && target.pid !== Atomics.load(state, 1)) gaps.push("ResultPidMismatch");
    const bound =
      target &&
      target.pid === Atomics.load(state, 1) &&
      frames.some((frame) => {
        const parsed = JSON.parse(frame) as {
          liveAtSampleEntry: boolean;
          beforeConservativeTimeoutBoundary: boolean;
        };
        return parsed.liveAtSampleEntry && parsed.beforeConservativeTimeoutBoundary;
      });
    Atomics.store(state, 2, bound ? 1 : 0);
    Atomics.store(state, 3, frames.length);
    writeLifecycle("observer-finished");
    Atomics.store(state, 0, 4);
    Atomics.notify(state, 0);
  } catch (error) {
    gaps.push(errorText(error));
    try {
      writeLifecycle("UNKNOWN");
    } catch {
      /* parent records observer unavailability */
    }
    Atomics.store(state, 0, -1);
    Atomics.notify(state, 0);
  }
}

if (!isMainThread && (workerData as { vueTscObserver?: boolean } | null)?.vueTscObserver) {
  parentPort!.on("message", (request: Request) => observe(request));
}
