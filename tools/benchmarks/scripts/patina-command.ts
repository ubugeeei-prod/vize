/** Retain child bytes and exit metadata before strict output decoding. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256, writeJson } from "./patina-profile-support.ts";

export interface CommandEvidence {
  label: string; argv: string[]; cwd: string;
  status: number | null; signal: string | null; error: string | null;
  stdoutBytes: number; stderrBytes: number; stdoutSha256: string; stderrSha256: string;
}

export function assertFreshTarget(target: string): void {
  assert(!existsSync(target), `target directory must be absent before a clean build: ${target}`);
}

export function retainedCommand(
  directory: string, label: string, argv: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
  save: (record: CommandEvidence) => void,
): { status: number | null; stdout: string; stderr: string } {
  assert(/^[a-zA-Z0-9._-]+$/.test(label), "unsafe evidence label");
  const executable = argv[0]; assert(executable);
  const child = spawnSync(executable, argv.slice(1), { ...options, maxBuffer: 256 * 1024 * 1024 });
  const stdout = child.stdout ?? Buffer.alloc(0), stderr = child.stderr ?? Buffer.alloc(0);
  writeFileSync(join(directory, `${label}.stdout.bin`), stdout);
  writeFileSync(join(directory, `${label}.stderr.bin`), stderr);
  const record: CommandEvidence = {
    label, argv: [...argv], cwd: options.cwd, status: child.status, signal: child.signal,
    error: child.error?.message ?? null, stdoutBytes: stdout.byteLength, stderrBytes: stderr.byteLength,
    stdoutSha256: sha256(stdout), stderrSha256: sha256(stderr),
  };
  writeJson(join(directory, `${label}.command.json`), record, true);
  save(record);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  return { status: child.status, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) };
}
