import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { write } from "./shared.ts";

export type ResourceCustody = { driverHash: string; dependencySource: string };
export type Ready = {
  schema: "vize.patina.resource-ready.v1";
  nonce: string;
  observer_pid: number;
  parent_pid: number;
  process_group_id: number;
  session_id: number;
  driver_sha256: string;
  dependency_source: string;
};

export function authenticateReady(
  value: unknown,
  expected: ResourceCustody & { nonce: string; helperPid: number; callerPid: number },
): Ready {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  const packet = value as Record<string, unknown>;
  assert.equal(Object.keys(packet).length, 8);
  assert.equal(packet.schema, "vize.patina.resource-ready.v1");
  assert.match(expected.nonce, /^[a-f0-9]{64}$/u);
  assert.equal(packet.nonce, expected.nonce);
  for (const field of ["observer_pid", "parent_pid", "process_group_id", "session_id"] as const)
    assert.ok(Number.isSafeInteger(packet[field]) && Number(packet[field]) > 0);
  assert.notEqual(expected.helperPid, expected.callerPid);
  assert.equal(packet.observer_pid, expected.helperPid);
  assert.equal(packet.parent_pid, expected.callerPid);
  assert.equal(packet.process_group_id, expected.helperPid);
  assert.equal(packet.session_id, expected.helperPid);
  assert.equal(packet.driver_sha256, expected.driverHash);
  assert.equal(packet.dependency_source, expected.dependencySource);
  return packet as unknown as Ready;
}

export function createReadinessGate(
  expected: () => Parameters<typeof authenticateReady>[1],
  verifyFile: (raw: string) => void,
  acknowledge: (ready: Ready) => void,
) {
  let stopped = false,
    ready: Ready | undefined;
  return {
    stop() {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
    get ready() {
      return ready;
    },
    accept(raw: string) {
      if (stopped || ready) return;
      const candidate = authenticateReady(JSON.parse(raw), expected());
      verifyFile(raw);
      if (stopped) return;
      ready = candidate;
      acknowledge(candidate);
    },
  };
}

export async function captureResource(
  command: string,
  args: string[],
  prefix: string,
  custody: ResourceCustody,
  options: { timeout?: number; nonce?: string | null } = {},
) {
  assert.equal(process.platform, "linux");
  mkdirSync(dirname(prefix), { recursive: true });
  const stdout = openSync(`${prefix}.stdout`, "wx"),
    stderr = openSync(`${prefix}.stderr`, "wx");
  const nonce =
    options.nonce === null ? undefined : (options.nonce ?? randomBytes(32).toString("hex"));
  const started = new Date().toISOString();
  let ready: Ready | undefined, helperPid: number | undefined;
  let error: string | null = null,
    protocolError: string | null = null;
  let timedOut = false,
    raw = "";
  let cleanup: "none" | "owned-child" | "authenticated-group" = "none";
  let cleanupError: string | null = null;
  let status: number | null = null,
    signal: NodeJS.Signals | null = null;
  try {
    // This is the supported async spawn API. Cargo/packet runners stay sync.
    const child = spawn(command, args, { detached: true, stdio: ["pipe", "pipe", "pipe"] });
    const gate = createReadinessGate(
      () => {
        assert.ok(helperPid);
        return { ...custody, nonce: nonce ?? "", helperPid, callerPid: process.pid };
      },
      (line) => {
        assert.equal(
          readFileSync(`${args[0]}.ready.json`, "utf8"),
          line,
          "ready file differs from the actual helper pipe",
        );
      },
      (candidate) => {
        ready = candidate;
        // The Rust supervisor may spawn its target only after this ack.
        child.stdin.end(
          `${JSON.stringify({
            schema: "vize.patina.resource-ack.v1",
            nonce: candidate.nonce,
            observer_pid: candidate.observer_pid,
          })}\n`,
        );
      },
    );
    const stop = () => {
      // A queued spawn/data callback must never send control after cleanup.
      gate.stop();
      if (cleanup !== "none") return;
      try {
        if (ready) {
          cleanup = "authenticated-group";
          process.kill(-ready.process_group_id, "SIGKILL");
        } else {
          // No ack exists, so the reviewed supervisor cannot have a target.
          // The Child object is owned by this spawn; no receipt-supplied PID.
          cleanup = "owned-child";
          child.kill("SIGKILL");
        }
      } catch (caught) {
        if ((caught as NodeJS.ErrnoException).code !== "ESRCH")
          cleanupError = caught instanceof Error ? caught.message : String(caught);
      }
    };
    const fail = (caught: unknown) => {
      protocolError ??= caught instanceof Error ? caught.message : String(caught);
      stop();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, options.timeout ?? 600_000);
    await new Promise<void>((resolve) => {
      child.on("spawn", () => {
        helperPid = child.pid;
        if (gate.stopped) return;
        if (!helperPid) {
          fail(new Error("missing owned helper PID"));
          return;
        }
        child.stdin.write(
          `${JSON.stringify({
            schema: "vize.patina.resource-control.v1",
            ...(nonce === undefined ? {} : { nonce }),
            caller_pid: process.pid,
            observer_pid: helperPid,
            driver_sha256: custody.driverHash,
            dependency_source: custody.dependencySource,
          })}\n`,
        );
      });
      child.stdin.on("error", fail);
      child.stdout.on("data", (chunk: Buffer) => {
        try {
          writeSync(stdout, chunk);
          if (gate.stopped) return;
          raw += chunk.toString("utf8");
          assert.ok(raw.length <= 16_384, "oversized readiness packet");
          const newline = raw.indexOf("\n");
          if (newline < 0) return;
          assert.equal(raw.slice(newline + 1), "", "extra supervisor output");
          gate.accept(raw);
        } catch (caught) {
          fail(caught);
        }
      });
      child.stderr.on("data", (chunk: Buffer) => {
        try {
          writeSync(stderr, chunk);
        } catch (caught) {
          fail(caught);
        }
      });
      child.on("error", (caught) => {
        error = caught.message;
        stop();
      });
      child.on("close", (code, reason) => {
        status = code;
        signal = reason;
        clearTimeout(timer);
        if (!ready && !protocolError && !error && !timedOut)
          fail(new Error("resource observer closed before authenticated readiness"));
        if (code !== 0 || reason != null || error || protocolError || timedOut) stop();
        gate.stop();
        child.stdin.destroy();
        resolve();
      });
    });
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  const receipt = {
    command,
    args,
    started,
    ended: new Date().toISOString(),
    pid: helperPid ?? null,
    status,
    signal,
    error,
    protocol_error: protocolError,
    timed_out: timedOut,
    timeout_ms: options.timeout ?? 600_000,
    nonce: nonce ?? null,
    ready: ready ?? null,
    cleanup,
    cleanup_error: cleanupError,
  };
  write(`${prefix}.command.json`, receipt);
  return receipt;
}

export async function loggedResource(...args: Parameters<typeof captureResource>) {
  const receipt = await captureResource(...args);
  assert.equal(receipt.status, 0, `resource observer failed; retained ${args[2]}.stderr`);
  assert.equal(receipt.signal, null);
  assert.equal(receipt.error, null);
  assert.equal(receipt.protocol_error, null);
  assert.equal(receipt.cleanup_error, null);
  assert.equal(receipt.timed_out, false);
  assert.ok(receipt.ready);
  return receipt;
}
