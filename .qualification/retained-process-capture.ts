/** READY/GO caller. Guardian startup/finalization are outside the payload clock. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { lifetime, type Lifetime } from "./shipping-budget.ts";
import {
  durable,
  read,
  object,
  safeEnvironment,
  CLOCK,
  type Registry,
  type Request,
} from "./guardian-schema.ts";
import { inheritedRegistry, registerIntent } from "./guardian-registry.ts";
import { captureRecord } from "./guardian-result.ts";
import { verifyGuardianCustody } from "./verify-guardian-custody.ts";
import { sha } from "./types.ts";
export async function captureDirect(options: {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  directory: string;
  mode: "original-gnu" | "direct-native";
  owner?: Lifetime;
  capMs?: number;
  receiptEnv?: NodeJS.ProcessEnv;
  graceMs?: number;
  registry?: Registry;
  registryMaster?: boolean;
}) {
  assert.ok(process.platform !== "win32", "guardian owned-group proof requires POSIX");
  const owner = options.owner ?? lifetime();
  owner.assertOpen();
  const directory = path.resolve(options.directory),
    id = randomUUID();
  fs.mkdirSync(directory, { recursive: true });
  const capMs = owner.budget.childMs(
    options.capMs ?? (options.mode === "original-gnu" ? 125_000 : 120_000),
  );
  const registry = options.registry ?? inheritedRegistry(),
    registration = registry
      ? await registerIntent(registry, directory, owner.budget.anchor, id)
      : null;
  const request: Request = {
    version: 1,
    id,
    controllerPid: process.pid,
    binary: options.binary,
    args: options.args,
    cwd: options.cwd,
    directory,
    mode: options.mode,
    capMs,
    graceMs: options.graceMs ?? 2_000,
    receiptEnv: safeEnvironment(options.receiptEnv ?? options.env),
    anchor: { ...owner.budget.anchor },
    registration,
    master: options.registryMaster ?? false,
  };
  const requestPath = path.join(directory, "guardian-request.json");
  durable(requestPath, request);
  const guardianPath = fileURLToPath(new URL("./retained-process-guardian.ts", import.meta.url));
  // Legacy frozen contract readers resolve their authority relative to the
  // observer checkout. The actual payload retains options.cwd unchanged.
  const guardianCwd = fileURLToPath(new URL("../", import.meta.url));
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
    "GITHUB_SHA",
    "GITHUB_JOB",
  ])
    if (typeof process.env[key] === "string") env[key] = process.env[key];
  const stdout = fs.openSync(path.join(directory, "guardian-stdout.bin"), "wx"),
    stderr = fs.openSync(path.join(directory, "guardian-stderr.bin"), "wx");
  durable(path.join(directory, "launch-intent.json"), {
    version: 1,
    id,
    controllerPid: process.pid,
    requestPath,
    requestSha256: sha(fs.readFileSync(requestPath)),
    guardian: {
      executable: process.execPath,
      args: [guardianPath, requestPath],
      cwd: guardianCwd,
      env,
    },
    nativeEnvironment: "exact effective environment sent only in GO IPC memory",
    capMs,
    clock: CLOCK,
  });
  let closed = false,
    launcherStatus: number | null = null,
    launcherSignal: NodeJS.Signals | null = null,
    launchError: string | null = null,
    go = false;
  const child = spawn(process.execPath, [guardianPath, requestPath], {
    cwd: guardianCwd,
    env,
    stdio: ["ignore", stdout, stderr, "ipc"],
    detached: true,
  });
  const close = new Promise<void>((resolve) =>
    child.once("close", (status, signal) => {
      closed = true;
      launcherStatus = status;
      launcherSignal = signal;
      resolve();
    }),
  );
  child.once("error", (error) => {
    launchError = error.message;
  });
  const sendAbort = async (reason: string) => {
    if (child.connected)
      child.send({ type: "abort", reason }, (error) => {
        if (error) launchError ??= error.message;
      });
    const bound = Math.max(
      1,
      Math.min(
        options.graceMs === 60_000 ? 80_000 : 20_000,
        owner.budget.hardDeadlineMs - owner.budget.nowMs() - 1_000,
      ),
    );
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      close,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, bound);
      }),
    ]);
    clearTimeout(timer);
    if (!closed) {
      launchError ??= "guardian did not complete bounded cleanup; pending registry retained";
      child.kill("SIGTERM");
    }
  };
  const unregister = owner.register(
    "independent-shipping-guardian",
    { pid: child.pid ?? null, id, directory, registration },
    sendAbort,
  );
  child.on("message", (value: unknown) => {
    try {
      object(value);
      assert.equal(value.id, id);
      if (value.type === "ready") {
        assert.equal(value.guardianPid, child.pid);
        assert.equal(go, false);
        owner.assertOpen();
        const ready = read(path.join(directory, "ready.json"));
        object(ready);
        assert.equal(ready.id, id);
        assert.equal(ready.guardianPid, child.pid);
        assert.equal(ready.requestSha256, sha(fs.readFileSync(requestPath)));
        durable(path.join(directory, "parent-go.json"), {
          version: 1,
          id,
          guardianPid: child.pid,
          controllerPid: process.pid,
        });
        go = true;
        // Full host environment stays in this IPC message and the actual spawn only.
        child.send(
          {
            type: "go",
            id,
            env: Object.fromEntries(Object.entries(options.env).filter(([, v]) => v !== undefined)),
          },
          (error) => {
            if (error) {
              launchError ??= error.message;
              void sendAbort("GO IPC delivery failed");
            }
          },
        );
      } else assert.equal(value.type, "terminal");
    } catch (error) {
      launchError ??= String(error);
      void sendAbort("guardian handshake refused");
    }
  });
  const totalMs = Math.max(
    1,
    Math.min(
      capMs + (options.graceMs ?? 2_000) + 25_000,
      owner.budget.hardDeadlineMs - owner.budget.nowMs() - 1_000,
    ),
  );
  let total: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      close,
      new Promise<void>((resolve) => {
        total = setTimeout(() => {
          launchError ??= "bounded guardian lifecycle expired";
          void sendAbort(launchError).finally(resolve);
        }, totalMs);
      }),
    ]);
    await owner.settled();
  } finally {
    clearTimeout(total);
    unregister();
    for (const fd of [stdout, stderr]) {
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    durable(path.join(directory, "guardian-launcher.json"), {
      version: 1,
      id,
      pid: child.pid ?? null,
      closed,
      status: launcherStatus,
      signal: launcherSignal,
      error: launchError,
      controllerReason: owner.reason,
      go,
      clock: CLOCK,
    });
  }
  assert.ok(
    closed && launchError === null && launcherSignal === null,
    "guardian transport incomplete; original roots/registry preserved",
  );
  verifyGuardianCustody(directory, {
    id,
    token: registration?.registry.token ?? null,
    guardianPid: child.pid,
  });
  const terminal = read(path.join(directory, "terminal.json"));
  object(terminal);
  assert.equal(terminal.id, id);
  assert.equal(terminal.guardianPid, child.pid);
  const retained = fs.readFileSync(path.join(directory, "capture.json"));
  assert.equal(sha(retained), terminal.captureSha256);
  const value: unknown = JSON.parse(retained.toString("utf8"));
  captureRecord(value);
  assert.deepEqual(value.command, {
    executable: options.binary,
    args: options.args,
    cwd: options.cwd,
    env: request.receiptEnv,
  });
  const rawOut = fs.readFileSync(path.join(directory, "stdout.bin")),
    rawErr = fs.readFileSync(path.join(directory, "stderr.bin"));
  assert.equal(sha(rawOut), value.stdoutSha256);
  assert.equal(sha(rawErr), value.stderrSha256);
  return {
    ...value,
    stdout: rawOut,
    stderr: rawErr,
    rss: path.join(directory, "gnu-time.txt"),
    guardianClosed: closed,
    guardianRefused: terminal.refused !== false || owner.reason !== null,
    rawSealed: terminal.rawSealed === true,
    guardianLauncherStatus: launcherStatus,
  };
}
export function assertCaptureComplete(run: Awaited<ReturnType<typeof captureDirect>>): void {
  assert.equal(run.child.error, null);
  assert.equal(run.child.signal, null);
  assert.equal(run.forced, null);
  assert.equal(run.closed, true);
  assert.equal(run.residualGroupAfterClose, false);
  assert.equal(run.groupQuiescent, true);
  assert.deepEqual(run.cleanupErrors, []);
  assert.equal(run.guardianClosed, true);
  assert.equal(run.guardianRefused, false);
  assert.equal(run.rawSealed, true);
  assert.equal(run.guardianLauncherStatus, 0);
}
