import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  PAYLOAD_CLOCK_ID,
  runOwnedProcess,
  type DirectProcessOutcome,
  type GroupResult,
} from "../../tools/benchmarks/scripts/tsrx-observation/owned-process-group.ts";
import {
  captureProcessWithFiles,
  requireGuardianAdmission,
} from "../../tools/benchmarks/scripts/tsrx-observation/retained-process-capture.ts";
const fixture = fileURLToPath(new URL("./tsrx-owned-process-fixture.ts", import.meta.url));
async function scope(run: (root: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "owned-process-group-controls-"));
  try {
    await run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
async function execute(
  root: string,
  mode: string,
  hook: (outcome: Readonly<DirectProcessOutcome>) => void,
  timeoutMs = 1500,
): Promise<GroupResult> {
  const stdoutFd = openSync(join(root, "stdout.bin"), "wx"),
    stderrFd = openSync(join(root, "stderr.bin"), "wx");
  try {
    return await runOwnedProcess(process.execPath, [fixture, mode, join(root, "grandchild.pid")], {
      cwd: root,
      env: {},
      timeoutMs,
      stdoutFd,
      stderrFd,
      onDirectClose: hook,
    });
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
}
function retainDirect(root: string, outcome: Readonly<DirectProcessOutcome>): void {
  writeFileSync(join(root, "direct.json"), JSON.stringify(outcome), { flag: "wx" });
}

test("owned process group clean close records direct outcome before confirmed finalization", async () => {
  await scope(async (root) => {
    let direct: Readonly<DirectProcessOutcome> | undefined;
    const result = await execute(root, "clean", (outcome) => {
      direct = outcome;
      retainDirect(root, outcome);
    });
    assert(direct);
    assert.equal(direct.status, 0);
    assert.equal(direct.error, null);
    assert.equal(direct.residualAtClose, false);
    assert.equal(direct.clockId, PAYLOAD_CLOCK_ID);
    assert.equal(result.elapsedNs, direct.elapsedNs);
    assert(result.elapsedNs !== null && result.elapsedNs > 0);
    assert.deepEqual(result.finalization, {
      residualAtClose: false,
      killAttempted: false,
      confirmed: true,
      error: null,
    });
    requireGuardianAdmission(0, result);
    assert.throws(
      () => requireGuardianAdmission(1, result),
      /guardian launcher did not exit cleanly/u,
    );
    assert.deepEqual(readFileSync(join(root, "stdout.bin")), Buffer.from([0xff, 0, 0x61]));
    assert.deepEqual(readFileSync(join(root, "stderr.bin")), Buffer.from([0xfe, 0, 0x62]));
  });
});

test("owned process group refuses exit-zero orphan and retains direct outcome before descendant finalization", async () => {
  await scope(async (root) => {
    const result = await execute(root, "orphan", (outcome) => retainDirect(root, outcome));
    const direct: unknown = JSON.parse(readFileSync(join(root, "direct.json"), "utf8"));
    assert.deepEqual(direct, {
      status: 0,
      signal: null,
      error: "owned descendants remained after direct-child close",
      nativeError: null,
      directClosed: true,
      pid: result.pid,
      elapsedNs: result.elapsedNs,
      clockId: PAYLOAD_CLOCK_ID,
      residualAtClose: true,
    });
    assert.equal(result.finalization.residualAtClose, true);
    assert.equal(result.finalization.killAttempted, true);
    assert.match(result.error ?? "", /owned descendants/u);
    assert.match(readFileSync(join(root, "stdout.bin"), "utf8"), /grandchild ready/u);
    assert(Number(readFileSync(join(root, "grandchild.pid"), "utf8")) > 1);
    const stopped = readFileSync(join(root, "stdout.bin"));
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(readFileSync(join(root, "stdout.bin")), stopped);
  });
});

test("owned process group timeout kills same-group grandchild and retains partial streams", async () => {
  await scope(async (root) => {
    const result = await execute(root, "timeout-grandchild", (outcome) =>
      retainDirect(root, outcome),
    );
    assert.equal(result.status, null);
    assert.equal(result.signal, "SIGKILL");
    assert.match(result.error ?? "", /ETIMEDOUT/u);
    assert.equal(result.finalization.killAttempted, true);
    assert.equal(result.directClosed, true);
    assert(result.elapsedNs !== null && result.elapsedNs > 0);
    assert.match(readFileSync(join(root, "stdout.bin"), "utf8"), /parent remains live/u);
    assert.match(readFileSync(join(root, "stderr.bin"), "utf8"), /grandchild stderr/u);
    const direct: unknown = JSON.parse(readFileSync(join(root, "direct.json"), "utf8"));
    assert(direct && typeof direct === "object" && "signal" in direct);
    assert.equal(direct.signal, "SIGKILL");
    const stopped = readFileSync(join(root, "stdout.bin"));
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(readFileSync(join(root, "stdout.bin")), stopped);
  });
});

test("owned process group catches persistence-hook failure and still completes bounded finalization", async () => {
  await scope(async (root) => {
    let direct: Readonly<DirectProcessOutcome> | undefined;
    const result = await execute(root, "orphan", (outcome) => {
      direct = outcome;
      throw new Error("typed hook storage refusal");
    });
    assert(direct);
    assert.equal(direct.status, 0);
    assert.equal(direct.residualAtClose, true);
    assert.equal(result.hookErrors.onDirectClose, "typed hook storage refusal");
    assert.equal(result.finalization.killAttempted, true);
    assert.notEqual(result.error, null);
    const stdoutFd = openSync(join(root, "spawn-stdout.bin"), "wx"),
      stderrFd = openSync(join(root, "spawn-stderr.bin"), "wx");
    try {
      const spawnFailure = await runOwnedProcess(process.execPath, [fixture, "clean"], {
        cwd: root,
        env: {},
        timeoutMs: 1500,
        stdoutFd,
        stderrFd,
        onSpawn: () => {
          throw new Error("typed spawn storage refusal");
        },
      });
      assert.equal(spawnFailure.hookErrors.onSpawn, "typed spawn storage refusal");
      assert.equal(spawnFailure.finalization.killAttempted, true);
      assert.equal(spawnFailure.directClosed, true);
      assert.notEqual(spawnFailure.error, null);
    } finally {
      closeSync(stdoutFd);
      closeSync(stderrFd);
    }
  });
});

test("guardian refuses orphaned payload even after kill while preserving immutable native outcome and raw bytes", async () => {
  await scope(async (root) => {
    const previous = process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
    process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = String(
      Math.min(Date.now() + 300000, previous === undefined ? Infinity : Number(previous)),
    );
    const rawDir = join(root, "raw"),
      command = [process.execPath, fixture, "orphan", join(root, "grandchild.pid")];
    try {
      assert.throws(
        () =>
          captureProcessWithFiles({
            command,
            supervisor: command,
            cwd: root,
            env: {},
            rawDir,
            stdoutFile: join(rawDir, "stdout.bin"),
            stderrFile: join(rawDir, "stderr.bin"),
            observerTimeoutMs: 3000,
            phase: "typed-orphan",
          }),
        /guardian launcher did not exit cleanly/u,
      );
      const direct: unknown = JSON.parse(readFileSync(join(rawDir, "native-outcome.json"), "utf8"));
      assert(
        direct && typeof direct === "object" && "status" in direct && "residualAtClose" in direct,
      );
      assert.equal(direct.status, 0);
      assert.equal(direct.residualAtClose, true);
      assert.match(readFileSync(join(rawDir, "stdout.bin"), "utf8"), /grandchild ready/u);
      assert(readFileSync(join(rawDir, "guardian-group-result.json")).byteLength > 0);
    } finally {
      if (previous === undefined) delete process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
      else process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = previous;
    }
  });
});

test("guardian restricts wrapper controls to explicit preflight payload and preserves the exact child environment", async () => {
  await scope(async (root) => {
    const previous = process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
    process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = String(
      Math.min(Date.now() + 300000, previous === undefined ? Infinity : Number(previous)),
    );
    const command = [process.execPath, fixture, "environment"],
      env = {
        ...Object.fromEntries(
          Object.entries(process.env).filter(
            ([name]) => !name.startsWith("TSRX_OBSERVER_") && !name.startsWith("VIZE_PREFLIGHT_"),
          ),
        ),
        VIZE_PREFLIGHT_ROLE: "base",
      };
    const options = (name: string) => {
      const rawDir = join(root, name);
      return {
        command,
        supervisor: command,
        cwd: root,
        env,
        rawDir,
        stdoutFile: join(rawDir, "stdout.bin"),
        stderrFile: join(rawDir, "stderr.bin"),
        observerTimeoutMs: 3000,
        phase: "typed-environment",
      };
    };
    try {
      assert.throws(() => captureProcessWithFiles(options("original")), /control variables/u);
      const result = captureProcessWithFiles({
        ...options("wrapper"),
        payloadKind: "preflight-wrapper",
      });
      assert.deepEqual(JSON.parse(result.stdout.toString("utf8")) as unknown, env);
      const direct: unknown = JSON.parse(readFileSync(result.nativeOutcomePath, "utf8"));
      assert(direct && typeof direct === "object" && "payloadKind" in direct);
      assert.equal(direct.payloadKind, "preflight-wrapper");
      const inheritedBudget = {
        ...env,
        TSRX_OBSERVER_WORK_DEADLINE_MS: process.env.TSRX_OBSERVER_WORK_DEADLINE_MS,
      };
      assert.throws(
        () =>
          captureProcessWithFiles({ ...options("original-with-job-budget"), env: inheritedBudget }),
        /control variables/u,
      );
      const jobBound = captureProcessWithFiles({
        ...options("job-bound-wrapper"),
        payloadKind: "preflight-wrapper",
        env: inheritedBudget,
      });
      assert.deepEqual(JSON.parse(jobBound.stdout.toString("utf8")), inheritedBudget);
      assert.throws(
        () =>
          captureProcessWithFiles({
            ...options("deadline-control"),
            payloadKind: "preflight-wrapper",
            env: { ...env, TSRX_OBSERVER_WORK_DEADLINE_MS: "100" },
          }),
        /control variables/u,
      );
    } finally {
      if (previous === undefined) delete process.env.TSRX_OBSERVER_WORK_DEADLINE_MS;
      else process.env.TSRX_OBSERVER_WORK_DEADLINE_MS = previous;
    }
  });
});
