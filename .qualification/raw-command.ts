/** Preopened raw files; direct outcome precedes bounded owned-group finalization and decoding. */
import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { requireLaunchBudget, workDeadlineMs } from "./work-budget.ts";
import { sha } from "./cache-campaign-schema.ts";
import { runOwnedProcess, type DirectProcessOutcome } from "./owned-process-group.ts";

function persist(path: string, value: unknown): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export async function runRawCommand(options: {
  command: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: string;
  stderr: string;
  receipt: string;
  timeoutMs: number;
}) {
  assert(options.command.length > 0);
  requireLaunchBudget(options.timeoutMs, options.command[0]!);
  for (const path of [options.stdout, options.stderr, options.receipt])
    mkdirSync(dirname(path), { recursive: true });
  const stdoutFd = openSync(options.stdout, "wx");
  let stderrFd: number | undefined;
  try {
    stderrFd = openSync(options.stderr, "wx");
    const payloadEnv = Object.fromEntries(
      Object.entries(options.env).filter(
        ([key]) => !key.startsWith("CANON_KEY_") && !key.startsWith("VIZE_PREFLIGHT_"),
      ),
    );
    const startedAt = new Date().toISOString(),
      environment = Object.fromEntries(
        Object.entries(payloadEnv).filter(([key]) =>
          /^(?:RUST(?:UP_TOOLCHAIN|C|FLAGS)|CARGO_(?:BUILD|TARGET|ENCODED_RUSTFLAGS|INCREMENTAL|PROFILE_))/u.test(
            key,
          ),
        ),
      );
    const metadata = {
      command: options.command,
      cwd: options.cwd,
      environment,
      startedAt,
      workDeadlineMs: workDeadlineMs(),
      timeoutMs: options.timeoutMs,
      stdout: options.stdout,
      stderr: options.stderr,
    };
    let direct: Readonly<DirectProcessOutcome> | undefined;
    const group = await runOwnedProcess(options.command[0]!, options.command.slice(1), {
      cwd: options.cwd,
      env: payloadEnv,
      timeoutMs: options.timeoutMs,
      stdoutFd,
      stderrFd,
      onSpawn: (pid) =>
        persist(`${options.receipt}.group-started.json`, { ...metadata, processGroupId: pid }),
      onDirectClose: (outcome) => {
        direct = outcome;
        persist(options.receipt, { ...metadata, finishedAt: new Date().toISOString(), ...outcome });
      },
    });
    // Unknown direct completion cannot turn into a fabricated exit-zero receipt.
    if (!existsSync(options.receipt))
      persist(options.receipt, {
        ...metadata,
        finishedAt: new Date().toISOString(),
        ...group,
        interpretation: "direct completion unresolved; HOLD",
      });
    persist(`${options.receipt}.group-finalization.json`, group);
    fsyncSync(stdoutFd);
    fsyncSync(stderrFd);
    for (const path of [options.stdout, options.stderr])
      assert(
        statSync(path).size <= 128 * 1024 * 1024,
        "raw command output exceeds the fixed decoding bound; actual files and outcome stay retained",
      );
    const stdout = readFileSync(options.stdout),
      stderr = readFileSync(options.stderr);
    const streams = {
      stdout: { path: options.stdout, bytes: stdout.length, sha256: sha(stdout) },
      stderr: { path: options.stderr, bytes: stderr.length, sha256: sha(stderr) },
    };
    persist(`${options.receipt}.streams.json`, streams);
    return { record: { ...metadata, ...(direct ?? group) }, group, streams, stdout, stderr };
  } finally {
    closeSync(stdoutFd);
    if (stderrFd !== undefined) closeSync(stderrFd);
  }
}
