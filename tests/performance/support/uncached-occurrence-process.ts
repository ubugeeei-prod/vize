import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateSupervision } from "./uncached-occurrence-budget/budget.ts";

export function hash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function capture(
  command: string,
  args: readonly string[],
  destination: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): { stdout: Buffer; stderr: Buffer; status: Record<string, unknown> } {
  fs.mkdirSync(destination);
  writeJson(path.join(destination, "invocation.json"), {
    command,
    args,
    cwd,
    parentPid: process.pid,
    environmentKeys: Object.keys(env).sort(),
    target: env.CARGO_TARGET_DIR ?? null,
    jobs: env.CARGO_BUILD_JOBS ?? null,
  });
  let out: number | undefined;
  let err: number | undefined;
  let result: ReturnType<typeof spawnSync> | undefined;
  let thrown: unknown;
  try {
    out = fs.openSync(path.join(destination, "stdout.bin"), "wx");
    err = fs.openSync(path.join(destination, "stderr.bin"), "wx");
    result = spawnSync(command, args, { cwd, env, stdio: ["ignore", out, err] });
  } catch (error) {
    thrown = error;
  } finally {
    if (out !== undefined) {
      fs.fsyncSync(out);
      fs.closeSync(out);
    }
    if (err !== undefined) {
      fs.fsyncSync(err);
      fs.closeSync(err);
    }
  }
  const error = result?.error ?? thrown;
  const status = {
    command,
    args,
    cwd,
    parentPid: process.pid,
    pid: result?.pid ?? null,
    status: result?.status ?? null,
    signal: result?.signal ?? null,
    error: error
      ? typeof error === "object"
        ? Object.fromEntries(
            Object.getOwnPropertyNames(error).map((key) => [key, Reflect.get(error, key)]),
          )
        : typeof error === "bigint"
          ? error.toString()
          : (JSON.stringify(error) ?? typeof error)
      : null,
  };
  writeJson(path.join(destination, "process.json"), status);
  // Original FDs are closed and status exists before reading/hashing/decoding.
  const stdout = fs.readFileSync(path.join(destination, "stdout.bin"));
  const stderr = fs.readFileSync(path.join(destination, "stderr.bin"));
  writeJson(path.join(destination, "streams.json"), {
    stdoutBytes: stdout.length,
    stderrBytes: stderr.length,
    stdoutSha256: hash(stdout),
    stderrSha256: hash(stderr),
  });
  return { stdout, stderr, status };
}
export function requireSuccess(value: ReturnType<typeof capture>): void {
  assert.equal(value.status.error, null);
  assert.equal(value.status.signal, null);
  assert.equal(value.status.status, 0, "process failed; original raw status remains authoritative");
}
export function run(
  command: string,
  args: readonly string[],
  destination: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): { stdout: string; stderr: string } {
  const deadline = Number(process.env.VIZE_UNCACHED_WORK_DEADLINE_EPOCH_SECONDS) * 1000;
  assert.ok(Number.isSafeInteger(deadline) && deadline > 0, "first-step work deadline required");
  const helper = fileURLToPath(new URL("./uncached-occurrence-budget/budget.ts", import.meta.url));
  const value = capture(
    process.execPath,
    [helper, destination, String(deadline), command, ...args],
    destination,
    cwd,
    env,
  );
  requireSuccess(value);
  validateSupervision(
    JSON.parse(
      decode(fs.readFileSync(path.join(destination, "supervisor-status.json"))),
    ) as unknown,
  );
  return { stdout: decode(value.stdout), stderr: decode(value.stderr) };
}
export function object(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
export function listed(stdout: string): string[] {
  const names = stdout
    .split("\n")
    .filter((line) => line.endsWith(": test"))
    .map((line) => line.slice(0, -6))
    .sort();
  assert.equal(new Set(names).size, names.length, "duplicate libtest names");
  return names;
}
export function verifyNames(actual: readonly string[], expected: readonly string[]): void {
  assert.ok(expected.length > 0, "a correctness scope must contain named positives");
  assert.deepEqual([...actual].sort(), [...expected].sort());
}
export function verifyPassed(stdout: string, expected: readonly string[]): void {
  verifyNames(
    [...stdout.matchAll(/^test (.+) \.\.\. ok$/gmu)].map((match) => {
      const name = match[1];
      assert.ok(name !== undefined);
      return name;
    }),
    expected,
  );
  assert.doesNotMatch(stdout, /^test .+ \.\.\. (?:ignored|FAILED)$/gmu);
  const summaries = [
    ...stdout.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in .+$/gmu,
    ),
  ];
  assert.equal(summaries.length, 1);
  const summary = summaries[0];
  assert.ok(summary !== undefined);
  assert.deepEqual(summary.slice(1, 5).map(Number), [expected.length, 0, 0, 0]);
}
export function verifyTap(stdout: string, expected: readonly string[]): void {
  verifyNames(
    [...stdout.matchAll(/^ok \d+ - (.+)$/gmu)].map((match) => {
      assert.ok(match[1] !== undefined);
      return match[1];
    }),
    expected,
  );
  for (const [name, count] of [
    ["tests", expected.length],
    ["pass", expected.length],
    ["fail", 0],
    ["cancelled", 0],
    ["skipped", 0],
    ["todo", 0],
  ] as const) {
    assert.match(stdout, new RegExp("^# " + name + " " + count + "$", "mu"));
  }
  assert.match(stdout, new RegExp("^1\\.\\." + expected.length + "$", "mu"));
  assert.doesNotMatch(stdout, /^not ok |^ok .*#\s*(?:SKIP|TODO)/gmu);
}
