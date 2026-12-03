/** Causal source/physical controls only; no compiled CLI, bootstrap or Corsa credit. */
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { finalizeArchive } from "../../.github/actions/qualify-normal-observer/archive.ts";
import {
  actionRoot,
  componentEvidenceRoot,
  digest,
  fixedRoots,
  plain,
} from "../../.github/actions/qualify-normal-observer/budget.ts";
import type { ObserverBudget } from "../../.github/actions/qualify-normal-observer/budget.ts";
import {
  captureCommand,
  requireTransport,
} from "../../.github/actions/qualify-normal-observer/command.ts";
import { nativeSupervisor } from "./invocation-supervisor.ts";
import { NORMAL_SOURCE_LOCKS } from "./source-poststate.ts";
import { assertProductionEvidencePath } from "./observer.ts";
import { array, object, readJson, sha } from "./protocol.ts";

const ref = "1".repeat(40),
  driver = "2".repeat(40);
function write(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}
async function component(
  label: string,
  run: (budget: ObserverBudget, root: string) => Promise<void>,
): Promise<void> {
  const retained = process.env.NORMAL_OBSERVER_CONTROL_ROOT;
  if (retained) fs.mkdirSync(retained, { recursive: true });
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(retained ?? os.tmpdir(), `causal-${label}-`)),
  );
  const values = {
    RUNNER_TEMP: root,
    BENCH_PROFILE: "ci-opt",
    GITHUB_RUN_ID: "causal-component-only",
    GITHUB_RUN_ATTEMPT: "1",
    NORMAL_QUALIFICATION_DRIVER_SHA: driver,
    GITHUB_OUTPUT: path.join(root, "output.raw"),
  };
  const saved = new Map(Object.keys(values).map((key) => [key, process.env[key]]));
  let passed = false;
  try {
    Object.assign(process.env, values);
    const roots = fixedRoots(),
      start = Date.now() - 1000;
    fs.mkdirSync(roots.budget);
    fs.mkdirSync(roots.build);
    const budget: ObserverBudget = {
      schema: 1,
      startedAtMs: start,
      workDeadlineMs: start + 47 * 60000,
      captureDeadlineMs: start + 49 * 60000,
      archiveDeadlineMs: start + 52 * 60000,
      uploadDeadlineMs: start + 57 * 60000,
      run: values.GITHUB_RUN_ID,
      attempt: "1",
      profile: "ci-opt",
      driverSha: driver,
      actionRef: ref,
      actionRepository: "ubugeeei-prod/vize",
      roots,
      ownerFiles: Object.fromEntries(
        fs
          .readdirSync(actionRoot)
          .sort()
          .map((file) => [file, digest(plain(path.join(actionRoot, file)))]),
      ),
      node: {
        version: "v24.14.0",
        executable: process.execPath,
        sha256: sha(Buffer.from("component metadata only")),
      },
    };
    write(path.join(roots.budget, "budget.json"), budget);
    write(path.join(roots.budget, "creation-ledger.json"), {
      build: { path: roots.build, created: true },
      preflight: { path: roots.preflight, created: false },
      policy: { path: roots.policy, created: false },
    });
    write(path.join(root, "scope.json"), {
      fixtureOnly: true,
      initializedBudget: false,
      hosted: false,
      nativeCli: false,
    });
    await run(budget, root);
    passed = true;
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (passed && !retained) fs.rmSync(root, { recursive: true });
  }
}

test(
  "late missing or corrupt terminal never signals an unrelated live control group",
  { timeout: 15000 },
  async () => {
    for (const state of ["missing", "corrupt", "unconfirmed"])
      await component(state, async (budget, root) => {
        const ready = path.join(root, "ready.raw");
        const child = spawn(
          process.execPath,
          [
            "-e",
            "require('node:fs').writeFileSync(process.argv[1],String(process.pid));setTimeout(()=>{},60000)",
            ready,
          ],
          {
            detached: true,
            stdio: "ignore",
            env: { HOME: process.env.HOME, PATH: process.env.PATH },
          },
        );
        try {
          await once(child, "spawn");
          assert.ok(child.pid);
          for (let attempt = 0; !fs.existsSync(ready) && attempt < 100; attempt++) await delay(10);
          assert.equal(fs.readFileSync(ready, "utf8"), String(child.pid));
          const directory = path.join(budget.roots.build, "unknown-launch");
          fs.mkdirSync(directory);
          write(path.join(directory, "intent.json"), {
            componentOnly: true,
            command: ["not-an-owned-production-launch"],
          });
          write(path.join(directory, "spawn.json"), { pid: child.pid, componentOnly: true });
          if (state === "corrupt")
            fs.writeFileSync(path.join(directory, "group-status.json"), "{bad");
          if (state === "unconfirmed")
            write(path.join(directory, "group-status.json"), {
              finalization: { confirmed: false },
            });
          await assert.rejects(finalizeArchive(ref));
          await delay(25);
          assert.equal(child.exitCode, null);
          assert.equal(child.signalCode, null);
          process.kill(child.pid, 0);
          const inputs = object(readJson(path.join(budget.roots.upload, "archive-inputs.json")));
          assert.ok(
            array(inputs.groups).some((value) => {
              const row = object(value);
              return (
                row.directory === directory &&
                row.lateSignalAttempted === false &&
                row.terminalConfirmed === false
              );
            }),
          );
          assert.equal(
            object(readJson(path.join(budget.roots.upload, "archive-failure.json"))).complete,
            false,
          );
          assert.deepEqual(
            fs.readFileSync(path.join(directory, "spawn.json")),
            fs.readFileSync(
              path.join(
                budget.roots.upload,
                "readable-fallback",
                path.basename(budget.roots.build),
                "unknown-launch/spawn.json",
              ),
            ),
          );
        } finally {
          if (child.exitCode === null && child.signalCode === null) {
            const close = once(child, "close");
            child.kill("SIGKILL");
            await close;
          }
        }
      });
    await component("component-data-boundary", async (budget) => {
      const directory = componentEvidenceRoot(budget);
      fs.mkdirSync(directory, { recursive: true });
      const intent = path.join(directory, "intent.json"),
        bytes = Buffer.from("ordinary component input; not a launch\n");
      fs.writeFileSync(intent, bytes);
      write(path.join(directory, "spawn.json"), { componentOnly: true });
      assert.throws(() => assertProductionEvidencePath(budget, directory));
      assert.throws(() => assertProductionEvidencePath(budget, path.join(directory, "native")));
      assertProductionEvidencePath(budget, path.join(budget.roots.build, "actual-production-call"));
      await finalizeArchive(ref);
      const inputs = object(readJson(path.join(budget.roots.upload, "archive-inputs.json")));
      assert.ok(
        array(inputs.groups).some((value) => {
          const row = object(value);
          return (
            row.directory === directory &&
            row.componentEvidenceOnly === true &&
            row.groupAuthority === false
          );
        }),
      );
      assert.ok(
        array(inputs.before).some((value) => {
          const row = object(value);
          return row.sha256 === sha(bytes) && row.bytes === bytes.length;
        }),
      );
      assert.equal(
        object(readJson(path.join(budget.roots.upload, "archive-status.json"))).complete,
        true,
      );
      assert.deepEqual(fs.readFileSync(intent), bytes);
    });
  },
);

test("both exact normal source trees authenticate every final lock pin independently", () => {
  const roles = {
    base: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
    head: "95426bdfc4fc012a2da05240e58785731bc2a5e5",
  };
  for (const [role, source] of Object.entries(roles)) {
    const cwd = process.env.SOURCE_PAIR_ROOT
      ? path.join(process.env.SOURCE_PAIR_ROOT, role)
      : process.cwd();
    if (process.env.SOURCE_PAIR_ROOT)
      assert.equal(
        execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }).trim(),
        source,
      );
    for (const [file, expected] of Object.entries(NORMAL_SOURCE_LOCKS))
      assert.equal(
        sha(execFileSync("git", ["show", `${source}:${file}`], { cwd })),
        expected,
        `${role}/${file}`,
      );
  }
});

test(
  "Linux GNU timeout preserves real124 and TERM cleanup before the outer observer bound",
  { skip: process.platform !== "linux", timeout: 12000 },
  async () => {
    await component("gnu-envelope", async (budget, root) => {
      const script =
        "process.on('SIGTERM',()=>{process.stdout.write('term\\n');setTimeout(()=>{process.stdout.write('clean\\n');process.exit(0)},500)});process.stdout.write('ready\\n');setInterval(()=>{},1000)";
      const invocation = nativeSupervisor([process.execPath, "-e", script], 1);
      assert.deepEqual(invocation.command.slice(0, 5), [
        "/usr/bin/timeout",
        "--foreground",
        "--signal=TERM",
        "--kill-after=2s",
        "1s",
      ]);
      assert.equal(invocation.envelope.observerMaximumPayloadMs, 6000);
      assert.equal(invocation.envelope.outerInterruptionIsObservationHold, true);
      const outcome = await captureCommand({
        command: invocation.command,
        cwd: root,
        env: { HOME: process.env.HOME, PATH: process.env.PATH },
        budget,
        phase: "work",
        maximumPayloadMs: invocation.envelope.observerMaximumPayloadMs,
        rawDirectory: path.join(budget.roots.build, "gnu"),
      });
      requireTransport(outcome);
      assert.equal(outcome.direct.status, 124);
      assert.equal(outcome.direct.signal, null);
      assert.equal(outcome.group.finalization.killAttempted, false);
      assert.equal(fs.readFileSync(outcome.stdoutFile, "utf8"), "ready\nterm\nclean\n");
      assert.equal(fs.readFileSync(outcome.stderrFile).length, 0);
    });
  },
);
