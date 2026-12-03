/** Synthetic guardian faults prove refusal only; no native or performance qualification. */
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  captureProcessWithFiles,
  RetainedProcessCaptureFailure,
} from "../../tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts";

for (const fault of ["missing terminal", "launcher timeout", "corrupt terminal"] as const) {
  test(`guardian ${fault} never signals a stale saved PID and retains original status`, async (t) => {
    const evidence = process.env.TSRX_CAPTURE_FALLBACK_EVIDENCE;
    if (evidence) mkdirSync(evidence, { recursive: true });
    const root = mkdtempSync(join(evidence ?? tmpdir(), "tsrx-capture-fallback-")),
      raw = join(root, "raw"),
      original = Buffer.from(
        '{"schema":1,"status":7,"signal":null,"error":null,"directClosed":true,"qualified":false}\n',
      ),
      stdout = Buffer.from([0xff, 0, 97]),
      stderr = Buffer.from([0xfe, 0, 98]),
      terminal = Buffer.from([0xff, 0, 123]);
    const unrelated = childProcess.spawn(
      process.execPath,
      [
        "-e",
        'process.send("ready");process.on("message",()=>process.send("alive"));setInterval(()=>{},1000)',
      ],
      { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] },
    );
    const closed = once(unrelated, "close"),
      previous = process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
    let restore = (): void => {};
    try {
      assert.equal((await once(unrelated, "message"))[0], "ready");
      assert(unrelated.pid && unrelated.pid > 1);
      process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = previous ?? String(Date.now() + 60_000);
      const signalAttempts: Array<{ pid: number; signal: string | number | undefined }> = [];
      const kill = t.mock.method(process, "kill", (pid: number, signal?: string | number) => {
        signalAttempts.push({ pid, signal });
        throw Object.assign(new Error("safe fixture: no process signal permitted"), {
          code: "ESRCH",
        });
      });
      const launcher = t.mock.method(
        childProcess,
        "spawnSync",
        (): childProcess.SpawnSyncReturns<Buffer> => {
          writeFileSync(join(raw, "payload-spawn.json"), JSON.stringify({ pid: unrelated.pid }));
          writeFileSync(join(raw, "native-outcome.json"), original);
          writeFileSync(join(raw, "stdout.bin"), stdout);
          writeFileSync(join(raw, "stderr.bin"), stderr);
          if (fault === "corrupt terminal")
            writeFileSync(join(raw, "guardian-group-result.json"), terminal);
          return {
            pid: 123,
            status: fault === "launcher timeout" ? null : 0,
            signal: fault === "launcher timeout" ? "SIGKILL" : null,
            error:
              fault === "launcher timeout"
                ? Object.assign(new Error("synthetic guardian ETIMEDOUT"), { code: "ETIMEDOUT" })
                : undefined,
            output: [null, Buffer.alloc(0), Buffer.alloc(0)],
            stdout: Buffer.alloc(0),
            stderr: Buffer.alloc(0),
          };
        },
      );
      syncBuiltinESMExports();
      restore = () => {
        launcher.mock.restore();
        kill.mock.restore();
        syncBuiltinESMExports();
      };
      assert.throws(
        () =>
          captureProcessWithFiles({
            command: [process.execPath, "-e", 'throw new Error("must not launch")'],
            supervisor: [process.execPath],
            cwd: root,
            env: {},
            rawDir: raw,
            stdoutFile: join(raw, "stdout.bin"),
            stderrFile: join(raw, "stderr.bin"),
            observerTimeoutMs: 5000,
            phase: `synthetic ${fault}`,
          }),
        RetainedProcessCaptureFailure,
      );
      assert.deepEqual(signalAttempts, [], "saved PID must authorize neither signals nor probes");
      const alive = once(unrelated, "message");
      unrelated.send("ping");
      assert.equal((await alive)[0], "alive");
      assert.equal(unrelated.killed, false);
      assert.deepEqual(readFileSync(join(raw, "native-outcome.json")), original);
      assert.deepEqual(readFileSync(join(raw, "stdout.bin")), stdout);
      assert.deepEqual(readFileSync(join(raw, "stderr.bin")), stderr);
      assert.equal(
        JSON.parse(readFileSync(join(raw, "payload-spawn.json"), "utf8")).pid,
        unrelated.pid,
      );
      assert.equal(existsSync(join(raw, "process-capture.json")), false);
      if (fault === "corrupt terminal")
        assert.deepEqual(readFileSync(join(raw, "guardian-group-result.json")), terminal);
      const launch = JSON.parse(readFileSync(join(raw, "guardian-launcher.json"), "utf8"));
      assert.equal(launch.status, fault === "launcher timeout" ? null : 0);
      assert.equal(launch.signal, fault === "launcher timeout" ? "SIGKILL" : null);
      assert.equal(
        launch.error,
        fault === "launcher timeout" ? "synthetic guardian ETIMEDOUT" : null,
      );
      const refusal = JSON.parse(readFileSync(join(raw, "guardian-fallback-refusal.json"), "utf8"));
      assert.equal(refusal.qualified, false);
      assert.equal(refusal.admission, "HOLD");
      assert.equal(refusal.ownership, "UNKNOWN");
      assert.equal(refusal.signalAttempted, false);
      assert(existsSync(raw), "unadmitted raw root remains physical");
    } finally {
      restore();
      if (previous === undefined) delete process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
      else process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = previous;
      unrelated.kill("SIGTERM");
      await closed;
      if (!evidence) rmSync(root, { recursive: true, force: true });
    }
  });
}
