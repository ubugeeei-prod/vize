/** Retain compiler streams, canonical binary and outcome before validating either. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  openSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";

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
export function captureBuild(command: string, args: string[], options: BuildCapture) {
  const stdout = openSync(options.stdout, "wx"),
    stderr = openSync(options.stderr, "wx");
  let status: number | null = null,
    signal: NodeJS.Signals | null = null;
  let error: Error | undefined;
  try {
    const result = spawnSync(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", stdout, stderr],
      timeout: options.timeoutMs,
    });
    status = result.status;
    signal = result.signal;
    error = result.error;
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  // This is unqualified custody, not permission to use a failed/stale build.
  let binary: { path: string; sha256: string; bytes: number } | null = null;
  if (existsSync(options.executable)) {
    const stat = statSync(options.executable);
    copyFileSync(options.executable, options.binary);
    chmodSync(options.binary, stat.mode & 0o777);
    utimesSync(options.binary, stat.atime, stat.mtime);
    binary = {
      path: options.binary,
      bytes: stat.size,
      sha256: createHash("sha256").update(readFileSync(options.binary)).digest("hex"),
    };
  }
  const outcome = {
    command,
    args,
    cwd: options.cwd,
    status,
    signal,
    error: error ? { message: error.message, stack: error.stack } : null,
    expectedExecutable: options.executable,
    capturedBeforeValidation: binary,
    qualified: false,
    compilerEnvironment: Object.fromEntries(
      [
        "RUSTC",
        "RUSTUP_TOOLCHAIN",
        "RUSTC_WRAPPER",
        "RUSTC_WORKSPACE_WRAPPER",
        "RUSTFLAGS",
        "CARGO_ENCODED_RUSTFLAGS",
        "CARGO_TARGET_DIR",
        "CARGO_INCREMENTAL",
        "CARGO_BUILD_JOBS",
        "VIZE_RELEASE_VERSION",
        "CARGO_PROFILE_RELEASE_LTO",
        "CARGO_PROFILE_RELEASE_CODEGEN_UNITS",
        "CARGO_PROFILE_CI_OPT_LTO",
        "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS",
      ].map((key) => [key, options.env[key] ?? null]),
    ),
  };
  writeFileSync(options.outcome, JSON.stringify(outcome, null, 2) + "\n");
  assert.equal(error, undefined, `compiler failure retained in ${options.outcome}`);
  assert.equal(signal, null, `compiler signal retained in ${options.outcome}`);
  assert.equal(status, 0, `compiler failure: ${options.stderr}`);
  assert.ok(binary, `no canonical binary: ${options.outcome}`);
  return binary;
}
