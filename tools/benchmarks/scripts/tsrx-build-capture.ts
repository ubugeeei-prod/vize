/** Direct status/raw files precede all fallible canonical-image custody work. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import {
  captureProcessWithFiles,
  type CapturedProcess,
} from "./tsrx-observation/retained-process-capture.ts";
import { workDeadlineMs } from "./tsrx-observation/work-budget.ts";

interface BuildCapture {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: string;
  stderr: string;
  outcome: string;
  executable: string;
  binary: string;
  timeoutMs: number;
}
function save(path: string, value: unknown): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function captureBuild(command: string, args: string[], options: BuildCapture) {
  const env = Object.fromEntries(
    Object.entries(options.env).filter(
      ([key]) => !key.startsWith("TSRX_OBSERVER_") && !key.startsWith("VIZE_PREFLIGHT_"),
    ),
  );
  save(`${options.outcome}.expected-executable.json`, {
    command,
    args,
    cwd: options.cwd,
    executable: options.executable,
    retainedBinary: options.binary,
    timeoutMs: options.timeoutMs,
    outcome: options.outcome,
    qualified: false,
    interpretation: "pre-launch canonical target intent; no build or source admission",
  });
  let processResult: CapturedProcess | undefined;
  let transportError: unknown;
  try {
    processResult = captureProcessWithFiles({
      command: [command, ...args],
      supervisor: [command, ...args],
      cwd: options.cwd,
      env,
      rawDir: `${options.outcome}.transport`,
      stdoutFile: options.stdout,
      stderrFile: options.stderr,
      nativeOutcomeFile: options.outcome,
      observerTimeoutMs: Math.min(
        options.timeoutMs + 20_000,
        workDeadlineMs() - Date.now() - 15_000,
      ),
      phase: "compiler canonical-image capture",
    });
  } catch (error: unknown) {
    transportError = error;
    if (!existsSync(options.outcome))
      save(options.outcome, {
        command,
        args,
        cwd: options.cwd,
        status: null,
        signal: null,
        error: error instanceof Error ? error.message : String(error),
        directClosed: false,
        qualified: false,
        interpretation: "no authenticated direct completion; HOLD",
      });
  }
  // The immutable original outcome already exists, even if copying/hash/stat fails.
  let binary: { path: string; sha256: string; bytes: number } | null = null;
  let custodyError: unknown;
  try {
    if (existsSync(options.executable)) {
      const before = statSync(options.executable, { bigint: true });
      copyFileSync(options.executable, options.binary);
      const after = statSync(options.executable, { bigint: true });
      assert.equal(before.size, after.size);
      assert.equal(before.mtimeNs, after.mtimeNs);
      chmodSync(options.binary, Number(before.mode & 0o777n));
      utimesSync(options.binary, Number(before.atimeMs) / 1000, Number(before.mtimeMs) / 1000);
      const bytes = readFileSync(options.binary);
      assert.equal(BigInt(bytes.length), before.size);
      binary = {
        path: options.binary,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      };
    }
  } catch (error: unknown) {
    custodyError = error;
  }
  save(`${options.outcome}.custody.json`, {
    originalOutcome: options.outcome,
    expectedExecutable: options.executable,
    capturedBeforeValidation: binary,
    transportError:
      transportError instanceof Error ? transportError.message : (transportError ?? null),
    custodyError: custodyError instanceof Error ? custodyError.message : (custodyError ?? null),
    originalTargetPreserved: existsSync(options.executable),
    qualified: false,
  });
  if (transportError) throw transportError;
  if (custodyError) throw custodyError;
  assert(processResult, "compiler completion must be authenticated");
  assert.equal(processResult.error, null, `compiler transport failure: ${options.outcome}`);
  assert.equal(processResult.signal, null, `compiler signal retained in ${options.outcome}`);
  assert.equal(processResult.status, 0, `compiler failure: ${options.stderr}`);
  assert(binary, `no canonical binary: ${options.outcome}`);
  return binary;
}
