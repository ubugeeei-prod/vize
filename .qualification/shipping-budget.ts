/** Shared first-job90m budget;80m work plus10m complete-custody reserve. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const HARD_MS = 90 * 60_000;
const RESERVE_MS = 10 * 60_000;
function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
}
function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
export function bootId(): string {
  return process.platform === "linux"
    ? fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()
    : `host-control-${process.pid}`;
}
export function uptimeMs(): number {
  return process.platform === "linux"
    ? Math.floor(Number(fs.readFileSync("/proc/uptime", "utf8").split(" ")[0]) * 1000)
    : Math.floor(os.uptime() * 1000);
}
export class Budget {
  readonly anchor: Readonly<Record<string, unknown>>;
  readonly workDeadlineMs: number;
  readonly hardDeadlineMs: number;
  private readonly initialWallMs: number;
  private readonly initialUptimeMs: number;
  private readonly boot: string;
  constructor(input: unknown) {
    record(input);
    assert.equal(input.schema, "vize.shipping.observer.job-budget");
    assert.equal(input.version, 1);
    assert.ok(input.mode === "github-job" || input.mode === "host-control");
    for (const key of [
      "initialWallMs",
      "initialUptimeMs",
      "jobStartedMs",
      "workDeadlineMs",
      "hardDeadlineMs",
    ])
      assert.ok(typeof input[key] === "number" && Number.isSafeInteger(input[key]));
    assert.ok(
      typeof input.initialWallMs === "number" &&
        typeof input.initialUptimeMs === "number" &&
        typeof input.workDeadlineMs === "number" &&
        typeof input.hardDeadlineMs === "number",
    );
    assert.ok(typeof input.bootId === "string" && input.bootId === bootId());
    assert.ok(input.workDeadlineMs < input.hardDeadlineMs);
    if (input.mode === "github-job") {
      assert.equal(input.hardDeadlineMs, Number(input.jobStartedMs) + HARD_MS);
      assert.equal(input.workDeadlineMs, input.hardDeadlineMs - RESERVE_MS);
      for (const [key, env] of [
        ["runId", "GITHUB_RUN_ID"],
        ["runAttempt", "GITHUB_RUN_ATTEMPT"],
        ["driverRevision", "GITHUB_SHA"],
        ["jobName", "GITHUB_JOB"],
      ] as const) {
        assert.ok(typeof input[key] === "string" && typeof process.env[env] === "string");
        assert.equal(input[key], process.env[env]);
      }
      assert.ok(
        input.initialWallMs >= Number(input.jobStartedMs) &&
          input.initialWallMs < input.hardDeadlineMs,
      );
      assert.ok(typeof input.jobId === "number" && input.jobId > 0);
    }
    this.anchor = Object.freeze({ ...input });
    this.workDeadlineMs = input.workDeadlineMs;
    this.hardDeadlineMs = input.hardDeadlineMs;
    this.initialWallMs = input.initialWallMs;
    this.initialUptimeMs = input.initialUptimeMs;
    this.boot = input.bootId;
  }
  nowMs(): number {
    assert.equal(bootId(), this.boot);
    const uptime = uptimeMs();
    assert.ok(uptime >= this.initialUptimeMs, "monotonic job anchor");
    return Math.max(Date.now(), this.initialWallMs + uptime - this.initialUptimeMs);
  }
  remainingWorkMs(): number {
    return this.workDeadlineMs - this.nowMs();
  }
  childMs(existingCapMs: number): number {
    const result = Math.min(existingCapMs, this.remainingWorkMs());
    assert.ok(result > 0, "shared work deadline exhausted before launch");
    return result;
  }
  static control(durationMs = 60_000): Budget {
    const now = Date.now();
    return new Budget({
      schema: "vize.shipping.observer.job-budget",
      version: 1,
      mode: "host-control",
      jobStartedMs: now,
      initialWallMs: now,
      initialUptimeMs: uptimeMs(),
      bootId: bootId(),
      workDeadlineMs: now + durationMs,
      hardDeadlineMs: now + durationMs + 60_000,
    });
  }
}
type Cleanup = { label: string; metadata: unknown; run(reason: string): Promise<void> };
export class Lifetime {
  readonly budget: Budget;
  readonly directory: string;
  private readonly active = new Set<Cleanup>();
  private readonly timer: NodeJS.Timeout;
  private readonly job: boolean;
  private completion: Promise<void> = Promise.resolve();
  private readonly persistenceErrors: string[] = [];
  reason: string | null = null;
  private readonly onTerm = () => {
    void this.terminate("controller SIGTERM");
  };
  private readonly onInt = () => {
    void this.terminate("controller SIGINT");
  };
  constructor(budget: Budget, directory: string, job = false) {
    this.budget = budget;
    this.directory = directory;
    this.job = job;
    this.persist("anchor.json", budget.anchor);
    this.timer = setTimeout(
      () => {
        void this.terminate("absolute job work deadline");
      },
      Math.max(1, budget.remainingWorkMs()),
    );
    this.timer.unref();
    if (job) {
      process.on("SIGTERM", this.onTerm);
      process.on("SIGINT", this.onInt);
    }
  }
  private persist(file: string, value: unknown): void {
    try {
      write(path.join(this.directory, file), value);
    } catch (error) {
      this.persistenceErrors.push(String(error));
      if (this.job) process.exitCode = 1;
    }
  }
  assertOpen(): void {
    assert.deepEqual(this.persistenceErrors, [], "lifetime receipt must be durable before work");
    assert.equal(this.reason, null, this.reason ?? "work open");
    this.budget.childMs(1);
  }
  register(label: string, metadata: unknown, run: Cleanup["run"]): () => void {
    // A deadline racing the actual spawn cannot strand the just-created child.
    const owner = { label, metadata, run };
    this.active.add(owner);
    this.inventory();
    if (this.reason !== null) {
      const previous = this.completion;
      this.completion = Promise.allSettled([
        previous,
        Promise.resolve().then(() => run(this.reason ?? "terminated")),
      ]).then(() => this.inventory());
    } else if (this.persistenceErrors.length || this.budget.remainingWorkMs() <= 0)
      void this.terminate("deadline or persistence failure during owner registration");
    return () => {
      this.active.delete(owner);
      this.inventory();
    };
  }
  private inventory(): void {
    this.persist("active.json", {
      reason: this.reason,
      persistenceErrors: this.persistenceErrors,
      active: [...this.active].map(({ label, metadata }) => ({ label, metadata })),
    });
  }
  terminate(reason: string): Promise<void> {
    if (this.reason !== null) return this.completion;
    this.reason = reason;
    if (this.job) process.exitCode = 1;
    this.persist("termination-started.json", {
      reason,
      at: Date.now(),
      active: [...this.active].map(({ label, metadata }) => ({ label, metadata })),
    });
    // Each registered child/session cleanup has its own bounded kill/EOF wait.
    // Join every cleanup before a cache owner may finish; never abandon one.
    this.completion = Promise.allSettled(
      [...this.active].map((owner) => Promise.resolve().then(() => owner.run(reason))),
    ).then((results) => {
      this.persist("termination-closed.json", {
        reason,
        at: Date.now(),
        results: results.map((result) =>
          result.status === "fulfilled"
            ? { status: "fulfilled" }
            : { status: "rejected", error: String(result.reason) },
        ),
      });
    });
    return this.completion;
  }
  async settled(): Promise<void> {
    // Cleanup can register a newly observed child while this promise is pending.
    // Join the latest chain before an owner is allowed to remove its cache root.
    for (;;) {
      const current = this.completion;
      await current;
      if (current === this.completion) return;
    }
  }
  dispose(): void {
    clearTimeout(this.timer);
    if (this.job) {
      process.removeListener("SIGTERM", this.onTerm);
      process.removeListener("SIGINT", this.onInt);
    }
  }
}
let jobLifetime: Lifetime | undefined;
export function lifetime(): Lifetime {
  if (jobLifetime) return jobLifetime;
  const file = process.env.VIZE_SHIPPING_BUDGET_PATH;
  assert.ok(
    file && path.isAbsolute(file),
    "first workflow step must supply an immutable job budget",
  );
  const bytes = fs.readFileSync(file);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    process.env.VIZE_SHIPPING_BUDGET_SHA256,
    "unchanged first-step job anchor",
  );
  const parsed: unknown = JSON.parse(bytes.toString("utf8"));
  record(parsed);
  assert.equal(parsed.mode, "github-job");
  const evidence = process.env.VIZE_SHIPPING_OBSERVER_EVIDENCE ?? path.resolve("evidence");
  assert.ok(path.isAbsolute(evidence));
  jobLifetime = new Lifetime(
    new Budget(parsed),
    path.join(evidence, "lifetime", String(process.pid)),
    true,
  );
  return jobLifetime;
}
