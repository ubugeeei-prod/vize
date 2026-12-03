/** External setup/archive commands only; original benchmark controllers keep their own clocks. */
import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boundedPhaseMs } from "./work-budget.ts";
import { runOwnedProcess, type DirectProcessOutcome } from "./owned-process-group.ts";

function save(path: string, value: unknown): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + "\n");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export async function runPhaseCommand(options: {
  command: string[];
  cwd: string;
  owner: string;
  phase: "work" | "archive";
  maximumMs?: number;
  env?: NodeJS.ProcessEnv;
}) {
  assert(options.command.length > 0 && options.command.every((part) => typeof part === "string"));
  const timeoutMs = boundedPhaseMs(options.phase, options.maximumMs ?? 15 * 60_000);
  assert(!existsSync(options.owner), "phase evidence cannot be overwritten");
  mkdirSync(options.owner, { recursive: true });
  const env = Object.fromEntries(
    Object.entries(options.env ?? process.env).filter(
      ([key, value]) =>
        value !== undefined &&
        !key.startsWith("TSRX_OBSERVER_") &&
        !key.startsWith("VIZE_PREFLIGHT_"),
    ),
  );
  const metadata = {
    command: options.command,
    cwd: options.cwd,
    phase: options.phase,
    timeoutMs,
    qualified: false,
  };
  save(join(options.owner, "intent.json"), metadata);
  const stdout = openSync(join(options.owner, "stdout.bin"), "wx", 0o600);
  let stderr: number | undefined;
  try {
    stderr = openSync(join(options.owner, "stderr.bin"), "wx", 0o600);
    let direct: Readonly<DirectProcessOutcome> | undefined;
    const group = await runOwnedProcess(options.command[0]!, options.command.slice(1), {
      cwd: options.cwd,
      env,
      timeoutMs,
      stdoutFd: stdout,
      stderrFd: stderr,
      onSpawn: (pid) => save(join(options.owner, "spawn.json"), { pid, processGroupId: pid }),
      onDirectClose: (outcome) => {
        direct = outcome;
        save(join(options.owner, "outcome.json"), { ...metadata, ...outcome });
      },
    });
    if (!existsSync(join(options.owner, "outcome.json")))
      save(join(options.owner, "outcome.json"), {
        ...metadata,
        ...group,
        interpretation: "unresolved direct outcome; HOLD",
      });
    save(join(options.owner, "group.json"), group);
    fsyncSync(stdout);
    fsyncSync(stderr);
    assert(
      direct &&
        group.directClosed &&
        group.finalization.confirmed &&
        group.finalization.residualAtClose === false,
      "phase group unresolved",
    );
    assert.equal(group.error, null, "phase transport refused");
    assert.equal(group.hookErrors.onSpawn, null);
    assert.equal(group.hookErrors.onDirectClose, null);
    assert.equal(group.signal, null);
    assert.equal(group.status, 0, "phase command failed; original raw/status retained");
    return group;
  } finally {
    closeSync(stdout);
    if (stderr !== undefined) closeSync(stderr);
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [phase, owner, ...command] = process.argv.slice(2);
  assert(phase === "work" || phase === "archive");
  assert(owner && command.length > 0);
  await runPhaseCommand({ phase, owner, command, cwd: process.cwd() });
}
