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
  readProc,
  samplerSha256,
  sha256,
  startSampler,
  stopSampler,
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
function launch(mode: string) {
  const spawnNs = process.hrtime.bigint().toString();
  const child = spawn(process.execPath, [actor, mode], { stdio: ["pipe", "pipe", "pipe"] });
  const closed = exited(child);
  assert.ok(child.pid);
  const proc = readProc(child.pid);
  const anchor = { pid: child.pid, startTicks: proc.startTicks, spawnNs };
  let stdout = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.resume();
  return { child, closed, anchor, output: () => stdout };
}

void test(
  "actual pinned sampler closes with root/native positive RSS and no survivors",
  options,
  async (t) => {
    const samplerPath = process.env.VIZE_OBSERVER_LINUX_SAMPLER;
    assert.ok(samplerPath, "exact pinned sampler path is mandatory on Linux");
    assert.equal(sha256(samplerPath), samplerSha256);
    const output = fs.mkdtempSync(path.join(os.tmpdir(), "vize-observer-linux-clean-"));
    const root = launch("root");
    let auditCompleted = false;
    const failures: string[] = [];
    const failure = (stage: string) => failures.push(stage);
    const owner = startSampler({
      samplerPath,
      anchor: root.anchor,
      output,
      auditCompleted: () => auditCompleted,
      failure,
    });
    t.after(async () => {
      if (root.child.exitCode === null && root.child.signalCode === null)
        root.child.stdin.end("stop\n");
      await root.closed;
      auditCompleted = true;
      if (owner.child.exitCode === null && owner.child.signalCode === null) {
        owner.child.kill("SIGKILL");
        await owner.closed;
      }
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
  const root = launch("root");
  t.after(async () => {
    if (root.child.exitCode === null && root.child.signalCode === null)
      root.child.stdin.end("stop\n");
    await root.closed;
  });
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
    const standin = launch("hang");
    t.after(async () => {
      if (standin.child.exitCode === null && standin.child.signalCode === null)
        standin.child.kill("SIGKILL");
      await standin.closed;
    });
    const failures: string[] = [];
    const started = performance.now();
    const { boundedSamplerCleanup } = await import("./support/real-project-observation-rss.ts");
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
