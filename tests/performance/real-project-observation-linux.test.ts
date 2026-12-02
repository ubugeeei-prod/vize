import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  assertNoSurvivors,
  auditRssFile,
  boundedSamplerCleanup,
  readProc,
  samplerSha256,
  sha256,
  startSampler,
  stopSampler,
  type Sampler,
  type Status,
} from "./support/real-project-observation-rss.ts";

const actor = fileURLToPath(new URL("./support/observation-linux-actor.ts", import.meta.url));
const options = { skip: process.platform !== "linux", timeout: 15_000 };
function exited(child: ChildProcessWithoutNullStreams): Promise<Status> {
  return new Promise((resolve, reject) => {
    child.once("close", (code, signal) => resolve({ code, signal }));
    child.once("error", reject);
  });
}
async function waitFor(operation: () => boolean): Promise<void> {
  const deadline = performance.now() + 5_000;
  while (!operation()) {
    assert.ok(performance.now() < deadline, "finite Linux integration condition deadline");
    await sleep(25);
  }
}
async function launch(mode: string) {
  const spawnNs = process.hrtime.bigint().toString();
  const child = spawn(process.execPath, [actor, mode], { stdio: ["pipe", "pipe", "pipe"] });
  const closed = exited(child);
  assert.ok(child.pid);
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.resume();
  try {
    const proc = readProc(child.pid);
    const anchor = { pid: child.pid, startTicks: proc.startTicks, spawnNs };
    return { child, closed, anchor, output: () => stdout };
  } catch (error) {
    // Root has not received "start", so it cannot own a native fixture yet.
    const cleanup = await boundedSamplerCleanup(
      {
        closed,
        anchor: null,
        stop: () => {
          child.kill("SIGKILL");
        },
        killSampler: () => {
          child.kill("SIGKILL");
        },
      },
      () => {},
    );
    assert.equal(cleanup.deathConfirmed, true, "failed fixture setup must confirm child close");
    throw error;
  }
}
async function cleanupFixture(root: Awaited<ReturnType<typeof launch>>): Promise<void> {
  let native: ReturnType<typeof readProc> | null = null;
  const failures: unknown[] = [];
  const captureNative = () => {
    const pid = Number(root.output().trim());
    if (!Number.isSafeInteger(pid) || pid <= 0) return;
    try {
      const observed = readProc(pid);
      assert.equal(observed.parentPid, root.anchor.pid);
      assert.ok(BigInt(observed.startTicks) >= BigInt(root.anchor.startTicks));
      native = observed;
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ESRCH")
      )
        return;
      failures.push({ stage: "fixture-native-capture", error });
    }
  };
  captureNative();
  try {
    const cleanup = await boundedSamplerCleanup(
      {
        closed: root.closed,
        anchor: root.anchor,
        stop: () => {
          if (
            !root.child.stdin.writableEnded &&
            root.child.exitCode === null &&
            root.child.signalCode === null
          )
            root.child.stdin.end("stop\n");
        },
        killSampler: () => {
          captureNative();
          root.child.kill("SIGKILL");
        },
      },
      (stage, error) => failures.push({ stage, error }),
    );
    assert.equal(cleanup.deathConfirmed, true, "fixture Root death must be confirmed");
    assert.equal(cleanup.cleanupFailed, false);
  } catch (error) {
    failures.push({ stage: "fixture-root-cleanup", error });
  }
  if (native !== null) {
    try {
      const observed: ReturnType<typeof readProc> = native;
      try {
        const current = readProc(observed.pid);
        if (current.startTicks === observed.startTicks && current.state !== "Z")
          process.kill(observed.pid, "SIGKILL");
      } catch (error) {
        if (
          !(
            error &&
            typeof error === "object" &&
            "code" in error &&
            (error.code === "ENOENT" || error.code === "ESRCH")
          )
        )
          throw error;
      }
      const deadline = performance.now() + 1_000;
      for (;;) {
        try {
          const current = readProc(observed.pid);
          if (current.startTicks !== observed.startTicks || current.state === "Z") break;
        } catch (error) {
          if (
            error &&
            typeof error === "object" &&
            "code" in error &&
            (error.code === "ENOENT" || error.code === "ESRCH")
          )
            break;
          throw error;
        }
        assert.ok(performance.now() < deadline, "owned native fixture survived finite cleanup");
        await sleep(10);
      }
    } catch (error) {
      failures.push({ stage: "fixture-native-cleanup", error });
    }
  }
  try {
    assertNoSurvivors([root.anchor]);
  } catch (error) {
    failures.push({ stage: "fixture-root-final-inspection", error });
  }
  if (failures.length > 0)
    throw new AggregateError(
      failures,
      "finite fixture cleanup failed after inspecting owned anchors",
    );
}

void test(
  "actual pinned sampler closes with root/native positive RSS and no survivors",
  options,
  async (t) => {
    const samplerPath = process.env.VIZE_OBSERVER_LINUX_SAMPLER;
    assert.ok(samplerPath, "exact pinned sampler path is mandatory on Linux");
    assert.equal(sha256(samplerPath), samplerSha256);
    const output = fs.mkdtempSync(path.join(os.tmpdir(), "vize-observer-linux-clean-"));
    const root = await launch("root");
    let auditCompleted = false;
    let owner: Sampler | null = null;
    const failures: string[] = [];
    const failure = (stage: string) => failures.push(stage);
    t.after(async () => {
      try {
        await cleanupFixture(root);
      } finally {
        auditCompleted = true;
        if (owner !== null) {
          const cleanup =
            owner.child.exitCode === null && owner.child.signalCode === null
              ? await stopSampler(owner, failure)
              : await boundedSamplerCleanup(
                  {
                    closed: owner.closed,
                    anchor: owner.samplerAnchor,
                    stop: () => {},
                    killSampler: () => {
                      owner?.child.kill("SIGKILL");
                    },
                  },
                  failure,
                );
          assert.equal(cleanup.deathConfirmed, true);
        }
      }
    });
    root.child.stdin.write("start\n");
    owner = startSampler({
      samplerPath,
      anchor: root.anchor,
      output,
      auditCompleted: () => auditCompleted,
      failure,
    });
    await waitFor(() => root.output().includes("\n"));
    const nativePid = Number(root.output().trim());
    assert.ok(Number.isSafeInteger(nativePid) && nativePid > 0);
    const nativeAnchor = readProc(nativePid);
    const rootImage = fs.realpathSync(process.execPath);
    const nativeImage = fs.realpathSync("/usr/bin/sleep");
    await waitFor(
      () =>
        fs.existsSync(owner.destination) &&
        fs.readFileSync(owner.destination, "utf8").includes('"executable":"' + nativeImage + '"'),
    );
    root.child.stdin.end("stop\n");
    assert.deepEqual(await root.closed, { code: 0, signal: null });
    auditCompleted = true;
    const cleanup = await stopSampler(owner, failure);
    assert.equal(cleanup.forcedStop, false);
    assert.equal(cleanup.cleanupFailed, false);
    assert.equal(cleanup.deathConfirmed, true);
    assert.deepEqual(cleanup.status, { code: 0, signal: null });
    assert.deepEqual(failures, []);
    const observation = auditRssFile(
      owner,
      { path: rootImage, sha256: sha256(rootImage) },
      { path: nativeImage, sha256: sha256(nativeImage) },
    );
    assert.ok(observation.samples > 0 && observation.sampledRootMaxKiB > 0);
    assert.ok(
      observation.identities.some(
        (entry) => entry.pid === nativePid && entry.startTicks === nativeAnchor.startTicks,
      ),
    );
    assert.ok(owner.samplerAnchor !== null);
    assertNoSurvivors([...observation.identities, root.anchor, owner.samplerAnchor]);
  },
);

void test("real premature sampler close remains an observation failure", options, async (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "vize-observer-linux-early-"));
  const root = await launch("root");
  t.after(() => cleanupFixture(root));
  root.child.stdin.write("start\n");
  const failures: string[] = [];
  const owner = startSampler({
    samplerPath: actor,
    anchor: root.anchor,
    output,
    auditCompleted: () => false,
    failure: (stage) => failures.push(stage),
  });
  // startSampler passes the root PID as argv[2]; this mode is deliberately invalid.
  const status = await owner.closed;
  assert.notEqual(status.code, 0);
  assert.equal(owner.closedBeforeAudit, true);
  assert.ok(failures.includes("sampler-premature-close"));
  assert.ok(owner.samplerAnchor !== null);
  assertNoSurvivors([owner.samplerAnchor]);
});

void test(
  "real hanging sampler is killed within shared cleanup bound and death is verified",
  options,
  async (t) => {
    const standin = await launch("hang");
    t.after(() => cleanupFixture(standin));
    const failures: string[] = [];
    const started = performance.now();
    const result = await boundedSamplerCleanup(
      {
        closed: standin.closed,
        anchor: standin.anchor,
        stop: () => standin.child.stdin.end("stop\n"),
        killSampler: () => {
          standin.child.kill("SIGKILL");
        },
      },
      (stage) => failures.push(stage),
      undefined,
      started,
    );
    assert.equal(result.forcedStop, true);
    assert.equal(result.deathConfirmed, true);
    assert.equal(result.cleanupFailed, false);
    assert.deepEqual(result.status, { code: null, signal: "SIGKILL" });
    assert.ok(failures.includes("sampler-grace-expired"));
    assert.ok(
      performance.now() - started < 4_000,
      "3s cleanup budget plus host scheduling allowance",
    );
    assertNoSurvivors([standin.anchor]);
  },
);
