/** Actual bootstrap guard plus blocked-child controls; no Vize or Rust calls. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { runPrework } from "./prework.ts";
import { Budget, Lifetime } from "./shipping-budget.ts";
import { observationEnvironment } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { object } from "./schema.ts";

const out = path.resolve(process.argv[2] ?? "evidence/prework-controls");
assert(!fs.existsSync(out));
fs.mkdirSync(out, { recursive: true });
const workflow = fs.readFileSync(".github/workflows/03-source-comparison.yml", "utf8");
const marker = "const guardSource = String.raw`",
  start = workflow.indexOf(marker) + marker.length;
assert(start >= marker.length);
const end = workflow.indexOf("`;\n", start);
assert(end > start);
const guard = workflow
  .slice(start, end)
  .split("\n")
  .map((line, index) => (index === 0 ? line : line.replace(/^ {10}/u, "")))
  .join("\n");
const digest = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const now = 1_800_000_000_000;
const anchor = {
  schema: "vize.shipping.observer.job-budget",
  version: 1,
  mode: "github-job",
  jobStartedMs: now,
  initialWallMs: now,
  initialUptimeMs: 100000,
  bootId: "controlled-boot",
  workDeadlineMs: now + 80 * 60000,
  hardDeadlineMs: now + 90 * 60000,
  runId: "1",
  runAttempt: "1",
  driverRevision: "a".repeat(40),
  jobName: "qualify",
};
function evaluate(
  options: {
    elapsed?: number;
    wallElapsed?: number;
    mode?: string;
    max?: string;
    mutate?: (value: Record<string, unknown>) => void;
    guardSha?: string;
    anchorSha?: string;
    boot?: string;
    uptime?: number;
  } = {},
) {
  const a: Record<string, unknown> = { ...anchor };
  options.mutate?.(a);
  const bytes = Buffer.from(JSON.stringify(a));
  let output = "";
  const env = {
    VIZE_SHIPPING_GUARD_SHA256: options.guardSha ?? digest(guard),
    VIZE_SHIPPING_BUDGET_PATH: "/anchor",
    VIZE_SHIPPING_BUDGET_SHA256: options.anchorSha ?? digest(bytes),
    GITHUB_RUN_ID: "1",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_SHA: "a".repeat(40),
    GITHUB_JOB: "qualify",
    GITHUB_OUTPUT: "/output",
  };
  const elapsed = options.elapsed ?? 0;
  const fakeFs = {
    readFileSync(file: string) {
      if (file === "/guard") return Buffer.from(guard);
      if (file === "/anchor") return bytes;
      if (file === "/proc/sys/kernel/random/boot_id") return options.boot ?? "controlled-boot";
      if (file === "/proc/uptime")
        return String((options.uptime ?? 100000 + elapsed) / 1000) + " 0";
      throw new Error("unexpected guard read:" + file);
    },
    appendFileSync(file: string, value: string) {
      assert.equal(file, "/output");
      output += value;
    },
  };
  vm.runInNewContext(guard, {
    require(name: string) {
      if (name === "node:fs") return fakeFs;
      if (name === "node:assert/strict") return assert;
      if (name === "node:crypto") return { createHash };
      throw new Error("unexpected guard import:" + name);
    },
    __filename: "/guard",
    process: { env, argv: ["node", "/guard", options.max ?? "5", options.mode ?? "work"] },
    TextDecoder,
    Date: { now: () => now + (options.wallElapsed ?? elapsed) },
  });
  return output;
}
assert.equal(evaluate(), "minutes=5\nseconds=300\n");
assert.equal(evaluate({ elapsed: 78 * 60000 }), "minutes=1\nseconds=110\n");
assert.equal(evaluate({ elapsed: 81 * 60000, mode: "hard", max: "6" }), "minutes=6\nseconds=360\n");
let refusals = 0;
for (const option of [
  { elapsed: 80 * 60000 },
  { elapsed: 79 * 60000 },
  { elapsed: 90 * 60000, mode: "hard" },
  { guardSha: "0".repeat(64) },
  { anchorSha: "0".repeat(64) },
  { boot: "other-boot" },
  { uptime: 99999 },
  { mode: "extended" },
  { max: "0" },
  { max: "81" },
  { max: "NaN" },
  {
    mutate(a: Record<string, unknown>) {
      a.hardDeadlineMs = now + 91 * 60000;
    },
  },
  {
    mutate(a: Record<string, unknown>) {
      a.workDeadlineMs = now + 81 * 60000;
    },
  },
  {
    mutate(a: Record<string, unknown>) {
      a.driverRevision = "b".repeat(40);
    },
  },
]) {
  assert.throws(() => evaluate(option));
  refusals++;
}
// Rolling the wall clock backwards cannot extend the monotonic work deadline.
assert.throws(() => evaluate({ elapsed: 80 * 60000, wallElapsed: -60000 }));
refusals++;
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "vize-prework-control-"));
let actors = 0;
try {
  for (const [name, code, expectSuccess] of [
    [
      "credential-view",
      "process.stdout.write(require('node:crypto').createHash('sha256').update(process.env.GH_TOKEN??'').digest('hex'));",
      true,
    ],
    [
      "blocked-sync",
      "process.stdout.write(Buffer.from([255,0]));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);",
      false,
    ],
  ] as const) {
    const owner = new Lifetime(
      Budget.control(expectSuccess ? 10000 : 400),
      path.join(out, name, "lifetime"),
    );
    const directory = path.join(out, name, "raw");
    const env = observationEnvironment(1);
    env.GH_TOKEN = "fixture-not-a-real-token";
    let failure: unknown;
    try {
      await runPrework({
        stage: name,
        command: process.execPath,
        args: ["-e", code],
        capMs: 5000,
        cwd,
        env,
        owner,
        directory,
      });
    } catch (error) {
      failure = error;
    } finally {
      owner.dispose();
    }
    if (expectSuccess) {
      assert.equal(failure, undefined);
      assert.equal(
        fs.readFileSync(path.join(directory, "stdout.bin"), "utf8"),
        digest("fixture-not-a-real-token"),
      );
    } else assert(failure);
    const captured: unknown = JSON.parse(
      fs.readFileSync(path.join(directory, "capture.json"), "utf8"),
    );
    assert(object(captured) && object(captured.command) && object(captured.command.env));
    assert.equal("GH_TOKEN" in captured.command.env, false);
    assert.equal(JSON.stringify(captured).includes("fixture-not-a-real-token"), false);
    assert.equal(captured.groupQuiescent, true);
    if (!expectSuccess) {
      assert(typeof captured.forced === "string");
      assert.deepEqual(fs.readFileSync(path.join(directory, "stdout.bin")), Buffer.from([255, 0]));
    }
    actors++;
  }
} finally {
  fs.rmSync(cwd, { recursive: true, force: true });
}
fs.writeFileSync(
  path.join(out, "complete.json"),
  JSON.stringify(
    {
      actualBootstrapGuardSha256: digest(guard),
      positiveDeadlineCases: 3,
      deadlineRefusals: refusals,
      blockedChildAndSafeEnvironmentActors: actors,
      wholePreworkOutOfProcessWatchdog: true,
      archiveMinutes: 2,
      uploadMinutes: 6,
      jobWorkHardReserveMinutes: [80, 90, 10],
      productInvocations: 0,
      rustBuilds: 0,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    positiveDeadlineCases: 3,
    deadlineRefusals: refusals,
    nodeActors: actors,
    productInvocations: 0,
    rustBuilds: 0,
  }),
);
