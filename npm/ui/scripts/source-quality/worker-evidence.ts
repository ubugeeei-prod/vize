import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { evidenceVariable } from "./evidence-activation.ts";
export { evidenceVariable };
type Streams = { stdout: string; stderr: string };
type Execution<T> = Promise<T> & { child: ChildProcess };
type Context = { argv: readonly string[]; index: number; total: number };

/** Observe the existing execFile result. Node's decoded streams remain authoritative. */
export function retainWorkerExecution<T extends Streams>(
  launch: () => Execution<T>,
  context: Context,
  root = process.env[evidenceVariable],
): Promise<T> {
  if (!root) return launch();
  const startedAt = new Date().toISOString();
  const startedNs = process.hrtime.bigint();
  const operation = launch();
  const child = operation.child;
  let exit: { observed: boolean; status: number | null; signal: string | null } = {
    observed: false,
    status: null,
    signal: null,
  };
  child.once("exit", (status, signal) => {
    exit = { observed: true, status, signal };
  });
  const retain = (value: unknown, returned: boolean) => {
    const finishedAt = new Date().toISOString();
    const finishedNs = process.hrtime.bigint();
    try {
      const streams = value as Partial<Streams>;
      const stdout = streams.stdout;
      const stderr = streams.stderr;
      if (typeof stdout !== "string" || typeof stderr !== "string") return;
      fs.mkdirSync(root, { recursive: true });
      const directory = fs.mkdtempSync(path.join(root, `shard-${process.pid}-${context.index}-`));
      fs.writeFileSync(path.join(directory, "stdout.txt"), stdout);
      fs.writeFileSync(path.join(directory, "stderr.txt"), stderr);
      const error = returned ? null : (value as NodeJS.ErrnoException & { killed?: boolean });
      fs.writeFileSync(
        path.join(directory, "result.json"),
        JSON.stringify(
          {
            schema: "vize.ui.lint-shard",
            version: 1,
            parentPid: process.pid,
            workerPid: child.pid ?? null,
            sourceRevision: process.env.GITHUB_SHA ?? null,
            runId: process.env.GITHUB_RUN_ID ?? null,
            runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
            cwd: process.cwd(),
            executable: process.execPath,
            ...context,
            startedAt,
            finishedAt,
            startedMonotonicNs: String(startedNs),
            finishedMonotonicNs: String(finishedNs),
            elapsedNs: String(finishedNs - startedNs),
            timestampAuthority:
              "parent launch and promise-settlement observations; no child execution or RPC endpoints",
            returned,
            exitEvent: exit,
            resultExitCode: child.exitCode,
            resultSignalCode: child.signalCode,
            error: error
              ? {
                  name: error.name,
                  message: error.message,
                  code: error.code ?? null,
                  signal: "signal" in error ? error.signal : null,
                  killed: error.killed ?? null,
                  stack: error.stack ?? null,
                }
              : null,
            streams: Object.fromEntries(
              Object.entries({ stdout, stderr }).map(([name, text]) => [
                name,
                {
                  bytes: Buffer.byteLength(text),
                  sha256: createHash("sha256").update(text).digest("hex"),
                  authority:
                    "whole UTF8 string captured by original execFile/maxBuffer; earlier raw bytes UNKNOWN",
                },
              ]),
            ),
            corsaChildWaitStatus: null,
            rpcFrameEndpoints: null,
          },
          null,
          2,
        ) + "\n",
      );
    } catch {
      // Observation cannot replace the original result or rejection.
    }
  };
  return operation.then(
    (value) => {
      retain(value, true);
      return value;
    },
    (error: unknown) => {
      retain(error, false);
      throw error;
    },
  );
}

/** The worker's actual sorted selection, before any native calls. */
export function retainWorkerRoster(
  files: readonly string[],
  shard: { readonly index: number; readonly total: number },
  root = process.env[evidenceVariable],
): void {
  if (!root) return;
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(
      path.join(root, `worker-${process.pid}-${shard.index}-roster.json`),
      JSON.stringify(
        {
          schema: "vize.ui.lint-roster",
          version: 1,
          workerPid: process.pid,
          shard,
          cwd: process.cwd(),
          files,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
  } catch {
    // Keep the lint result authoritative even if evidence storage is unavailable.
  }
}
