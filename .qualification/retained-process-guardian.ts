/** Independent READY/GO guardian. Native env exists only in the received GO object and spawn call. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Lifetime } from "./shipping-budget.ts";
import { capturePayload } from "./guardian-payload.ts";
import {
  object,
  environment,
  request,
  read,
  durable,
  guardianBudget,
  CLOCK,
} from "./guardian-schema.ts";
import { admitGo, registryAbort, sealAndJoin, verifyRegistration } from "./guardian-registry.ts";
import { captureRecord, type CaptureRecord } from "./guardian-result.ts";
import { sha } from "./types.ts";

async function main(): Promise<void> {
  const file = process.argv[2];
  assert.ok(file);
  const parsed: unknown = read(file);
  request(parsed);
  const options = parsed;
  assert.ok(process.send && process.platform !== "win32");
  const owner = new Lifetime(
    guardianBudget(options.anchor),
    path.join(options.directory, "guardian-lifetime"),
    true,
  );
  if (options.registration) {
    verifyRegistration(options.registration);
    const intent = read(path.join(options.registration.directory, "intent.json"));
    object(intent);
    assert.equal(options.registration.id, options.id);
    assert.equal(intent.directory, options.directory);
    assert.equal(intent.controllerPid, options.controllerPid);
    assert.equal(
      intent.anchorSha256,
      sha(JSON.stringify(options.anchor)),
      "original registered anchor before READY/GO",
    );
  }
  const stdout = fs.openSync(path.join(options.directory, "stdout.bin"), "wx");
  const stderr = fs.openSync(path.join(options.directory, "stderr.bin"), "wx");
  let running = false,
    finishing = false,
    done = false,
    called = false;
  let result: CaptureRecord | undefined,
    refusal: string | null = null;
  const errors: string[] = [];
  let nativePid: number | null = null;
  let readyTimer: NodeJS.Timeout | undefined, poll: NodeJS.Timeout | undefined;
  let complete: (() => void) | undefined;
  const completed = new Promise<void>((resolve) => {
    complete = resolve;
  });
  const publish = (name: string, data: unknown) => {
    durable(path.join(options.directory, name), data);
    if (options.registration) durable(path.join(options.registration.directory, name), data);
  };
  const abort = async (reason: string) => {
    if (done) return;
    refusal ??= reason;
    await owner.terminate(reason);
    if (!running) await finish();
  };
  async function finish(): Promise<void> {
    if (finishing) return;
    finishing = true;
    clearTimeout(readyTimer);
    clearInterval(poll);
    if (!result) {
      const rawCloseErrors: string[] = [];
      for (const fd of [stdout, stderr]) {
        try {
          fs.fsyncSync(fd);
        } catch (error) {
          if (!(called && error instanceof Error && "code" in error && error.code === "EBADF"))
            rawCloseErrors.push(String(error));
        }
        try {
          fs.closeSync(fd);
        } catch (error) {
          if (!(called && error instanceof Error && "code" in error && error.code === "EBADF"))
            rawCloseErrors.push(String(error));
        }
      }
      errors.push(...rawCloseErrors);
      const at = new Date().toISOString();
      result = {
        startedAt: at,
        finishedAt: at,
        command: {
          executable: options.binary,
          args: options.args,
          cwd: options.cwd,
          env: options.receiptEnv,
        },
        supervisor: {
          executable: options.binary,
          args: options.args,
          timeoutMs: options.capMs,
          totalOwnedProcessGroup: true,
        },
        pid: nativePid,
        child: {
          status: null,
          signal: null,
          error: refusal ?? "guardian did not produce a payload outcome",
        },
        nanos: 0,
        forced: refusal ?? "guardian admission refused",
        closed: false,
        residualGroupAfterClose: false,
        groupQuiescent: !called,
        cleanupErrors: rawCloseErrors,
        stdoutSha256: sha(fs.readFileSync(path.join(options.directory, "stdout.bin"))),
        stderrSha256: sha(fs.readFileSync(path.join(options.directory, "stderr.bin"))),
      };
      durable(
        path.join(options.directory, "native-outcome.json"),
        {
          child: result.child,
          closed: false,
          forced: result.forced,
          cleanupErrors: result.cleanupErrors,
          groupQuiescent: result.groupQuiescent,
          authority: called
            ? "unknown failed payload transport; no native credit"
            : "GO not admitted; no native process launched",
        },
        false,
      );
      durable(path.join(options.directory, "capture.json"), result, false);
    }
    let joined: unknown = null;
    if (options.master && options.registration) {
      try {
        const answer = await sealAndJoin(
          options.registration.registry,
          options.id,
          owner.budget.hardDeadlineMs,
        );
        joined = answer;
        if (!answer.complete) errors.push(...answer.errors);
      } catch (error) {
        errors.push(String(error));
      }
    }
    // Admission/protocol refusal is separate from a complete owned raw seal.
    // A known pre-GO refusal still proves no launch and closed empty raw FDs.
    const rawSealed = result.groupQuiescent && result.cleanupErrors.length === 0;
    const streams = Object.fromEntries(
      ["stdout", "stderr"].map((name) => {
        const file = path.join(options.directory, name + ".bin"),
          bytes = fs.readFileSync(file);
        return [name, { path: file, bytes: bytes.length, sha256: sha(bytes) }];
      }),
    );
    const terminal = {
      version: 1,
      id: options.id,
      token: options.registration?.registry.token ?? null,
      guardianPid: process.pid,
      controllerPid: options.controllerPid,
      payloadPid: result.pid,
      launched: called,
      groupQuiescent: result.groupQuiescent,
      rawSealed,
      refused:
        refusal !== null ||
        owner.reason !== null ||
        result.forced !== null ||
        !result.closed ||
        result.residualGroupAfterClose ||
        result.cleanupErrors.length > 0 ||
        errors.length > 0,
      errors,
      joined,
      streams,
      captureSha256: sha(fs.readFileSync(path.join(options.directory, "capture.json"))),
      clock: CLOCK,
    };
    publish("terminal.json", terminal);
    done = true;
    owner.dispose();
    process.exitCode = terminal.refused ? 2 : 0;
    if (process.connected) {
      process.send?.({ type: "terminal", id: options.id }, () => {
        if (process.connected) process.disconnect?.();
      });
    }
    complete?.();
  }
  process.once("disconnect", () => {
    void abort("controller IPC disconnected");
  });
  process.on("message", (value: unknown) => {
    void (async () => {
      object(value);
      if (value.type === "abort") {
        assert.equal(typeof value.reason, "string");
        await abort(typeof value.reason === "string" ? value.reason : "parent abort");
        return;
      }
      assert.equal(value.type, "go");
      assert.equal(value.id, options.id);
      assert.equal(running, false);
      assert.equal(finishing, false);
      environment(value.env);
      running = true;
      clearTimeout(readyTimer);
      if (options.registration) await admitGo(options.registration);
      assert.ok(
        process.connected && process.ppid === options.controllerPid,
        "controller died before GO admission",
      );
      owner.assertOpen();
      called = true;
      try {
        const payload = await capturePayload({
          binary: options.binary,
          args: options.args,
          cwd: options.cwd,
          env: value.env,
          receiptEnv: options.receiptEnv,
          directory: options.directory,
          mode: options.mode,
          owner,
          capMs: options.capMs,
          graceMs: options.graceMs,
          rawDescriptors: { stdout, stderr },
          onSpawn(pid) {
            nativePid = pid;
            publish("payload-spawn.json", {
              version: 1,
              id: options.id,
              guardianPid: process.pid,
              pid,
              processGroupId: pid,
              dedicated: true,
            });
          },
        });
        captureRecord(payload);
        result = payload;
      } catch (error) {
        errors.push(String(error));
        refusal ??= "guardian payload execution or retention failed";
        await owner.terminate(refusal);
      }
      running = false;
      await finish();
    })().catch(async (error) => {
      errors.push(String(error));
      refusal ??= "guardian protocol or payload failure";
      await owner.terminate(refusal);
      if (!called) {
        running = false;
        await finish();
      }
    });
  });
  const ready = {
    version: 1,
    id: options.id,
    token: options.registration?.registry.token ?? null,
    guardianPid: process.pid,
    controllerPid: options.controllerPid,
    requestSha256: sha(fs.readFileSync(file)),
    clock: CLOCK,
  };
  publish("ready.json", ready);
  readyTimer = setTimeout(
    () => {
      void abort("guardian READY did not receive GO before bounded startup deadline");
    },
    Math.max(1, Math.min(5_000, owner.budget.remainingWorkMs())),
  );
  poll = setInterval(() => {
    if (options.registration)
      try {
        const reason = registryAbort(options.registration);
        if (reason) void abort(reason);
      } catch (error) {
        errors.push(String(error));
        void abort("owned registry observation failed");
      }
  }, 25);
  if (!process.connected || process.ppid !== options.controllerPid)
    await abort("controller died before READY");
  else process.send({ type: "ready", id: options.id, guardianPid: process.pid });
  await completed;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
