/** Passive test transport hooks; no additional process, request, wait or product authority. */
import type { Readable } from "node:stream";

export interface ObservableLspProcess {
  readonly pid?: number | undefined;
  readonly stdout: Readable;
  readonly stderr: Readable;
  once(
    event: "close",
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
}
export interface LspSessionObservation {
  readonly beforeSpawn: (ns: bigint) => void;
  readonly spawned: (
    identity: Readonly<{ pid: number | null; ns: bigint; spawnIntentNs: bigint }>,
  ) => void;
  readonly client: (bytes: Buffer, ns: bigint) => void;
  readonly server: (bytes: Buffer, ns: bigint) => void;
  readonly stderr: (bytes: Buffer, ns: bigint) => void;
  readonly processError: (value: Readonly<{ name: string; message: string }>, ns: bigint) => void;
  readonly closed: (
    value: Readonly<{
      pid: number | null;
      code: number | null;
      signal: NodeJS.Signals | null;
      ns: bigint;
    }>,
  ) => void;
}
type Stage =
  | "before-spawn"
  | "spawned"
  | "client"
  | "server"
  | "stderr"
  | "process-error"
  | "closed";
export interface LspObservationFault {
  readonly stage: Stage;
  readonly firstError: unknown;
  readonly occurrences: number;
}
type MutableFault = { stage: Stage; firstError: unknown; occurrences: number };
const observations = new WeakMap<ObservableLspProcess, LspSessionObservation>();
const owners = new WeakMap<LspSessionObservation, ObservableLspProcess>();
const faults = new WeakMap<LspSessionObservation, Map<Stage, MutableFault>>();

function recordFault(observation: LspSessionObservation, stage: Stage, error: unknown): void {
  let rows = faults.get(observation);
  if (!rows) {
    rows = new Map();
    faults.set(observation, rows);
  }
  const existing = rows.get(stage);
  if (existing) existing.occurrences += 1;
  else rows.set(stage, { stage, firstError: error, occurrences: 1 });
}
function observe(observation: LspSessionObservation, stage: Stage, action: () => unknown): void {
  try {
    const result = action();
    if (
      result instanceof Promise ||
      (result !== null &&
        typeof result === "object" &&
        "then" in result &&
        typeof result.then === "function")
    ) {
      recordFault(observation, stage, new Error("LSP observation callbacks must be synchronous"));
      void Promise.resolve(result).catch((error: unknown) =>
        recordFault(observation, stage, error),
      );
    }
  } catch (error) {
    recordFault(observation, stage, error);
  }
}
/** At most seven fault records; synchronous throws retain the original first thrown value. */
export function sessionObservationFaults(
  observation: LspSessionObservation,
): readonly LspObservationFault[] {
  return [...(faults.get(observation)?.values() ?? [])].map((row) => Object.freeze({ ...row }));
}
export function beforeObservedLspSpawn(observation?: LspSessionObservation): void {
  if (!observation) return;
  const ns = process.hrtime.bigint();
  observe(observation, "before-spawn", () => observation.beforeSpawn(ns));
}
/** Register before the original capture/parser listeners, without receiving stdin/kill authority. */
export function attachLspObservation(
  child: ObservableLspProcess,
  observation?: LspSessionObservation,
  spawnIntentNs?: bigint,
): void {
  if (!observation) return;
  if (observations.has(child) || owners.has(observation)) {
    recordFault(
      observation,
      "spawned",
      new Error("one observer attachment per original LSP process and observer"),
    );
    return;
  }
  observations.set(child, observation);
  owners.set(observation, child);
  const ns = process.hrtime.bigint();
  observe(observation, "spawned", () => {
    if (typeof spawnIntentNs !== "bigint" || spawnIntentNs <= 0n || spawnIntentNs > ns)
      throw new Error("actual pre-spawn intent clock required");
    return observation.spawned(Object.freeze({ pid: child.pid ?? null, ns, spawnIntentNs }));
  });
  for (const stream of ["server", "stderr"] as const) {
    const readable = stream === "server" ? child.stdout : child.stderr;
    readable.on("data", (chunk: Buffer) => {
      const ns = process.hrtime.bigint();
      observe(observation, stream, () => {
        if (!Buffer.isBuffer(chunk)) throw new Error("original raw LSP chunks must remain Buffers");
        return observation[stream](privateBytes(chunk), ns);
      });
    });
  }
  child.once("error", (error) => {
    const ns = process.hrtime.bigint();
    observe(observation, "process-error", () =>
      observation.processError(Object.freeze({ name: error.name, message: error.message }), ns),
    );
  });
  child.once("close", (code, signal) => {
    const ns = process.hrtime.bigint();
    observe(observation, "closed", () =>
      observation.closed(Object.freeze({ pid: child.pid ?? null, code, signal, ns })),
    );
  });
}
/** Copy the exact original UTF8 frame; observer mutation cannot change the following real write. */
export function observeLspClientFrame(child: ObservableLspProcess, frame: string): void {
  const observation = observations.get(child);
  if (!observation) return;
  const ns = process.hrtime.bigint();
  observe(observation, "client", () =>
    observation.client(privateBytes(Buffer.from(frame, "utf8")), ns),
  );
}

/** An exposed .buffer must own only these bytes, never Node's pooled backing store. */
function privateBytes(bytes: Uint8Array): Buffer {
  const result = Buffer.from(new ArrayBuffer(bytes.byteLength));
  result.set(bytes);
  return result;
}
