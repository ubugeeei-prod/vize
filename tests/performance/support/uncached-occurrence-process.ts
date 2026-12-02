import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";

export function hash(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
export function writeJson(file: string, value: unknown): void {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export function decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export function run(
  command: string,
  args: readonly string[],
  destination: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): { stdout: string; stderr: string } {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "buffer",
    timeout: 0, // The prospective Actions job deadline remains authoritative.
    maxBuffer: 64 * 1024 * 1024, // Tool-output capture only; no product deadline.
  });
  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(destination + ".stdout.bin", stdout, { flag: "wx" });
  fs.writeFileSync(destination + ".stderr.bin", stderr, { flag: "wx" });
  const error = result.error;
  writeJson(destination + ".process.json", {
    command,
    args,
    cwd,
    timeoutMs: 0,
    maxBufferBytes: 64 * 1024 * 1024,
    status: result.status,
    signal: result.signal,
    error: error
      ? Object.fromEntries(
          Object.getOwnPropertyNames(error).map((key) => [key, Reflect.get(error, key)]),
        )
      : null,
    stdoutBytes: stdout.length,
    stderrBytes: stderr.length,
    stdoutSha256: hash(stdout),
    stderrSha256: hash(stderr),
  });
  // Raw bytes and original status exist before assertions or UTF-8 decoding.
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0, "process failed; retained raw streams/status are authoritative");
  return { stdout: decode(stdout), stderr: decode(stderr) };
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
