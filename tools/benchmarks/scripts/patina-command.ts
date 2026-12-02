/** Retain child bytes and exit metadata before strict output decoding. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sha256, writeJson } from "./patina-profile-support.ts";

export interface CommandEvidence {
  label: string; argv: string[]; cwd: string;
  status: number | null; signal: string | null; error: string | null;
  stdoutBytes: number; stderrBytes: number; stdoutSha256: string; stderrSha256: string;
}

export interface OutputSpec { source: string; name: string }
export interface CapturedOutput {
  source: string; retained: string; available: boolean; kind: string;
  files: { path: string; kind: string; bytes: number; sha256: string }[];
  error: string | null;
}

/** Copy every available output before interpreting any output's contents. */
export function captureProcessOutputs(directory: string, label: string, outputs: readonly OutputSpec[]): CapturedOutput[] {
  const destination = join(directory, `${label}-outputs`);
  mkdirSync(destination, { recursive: true });
  const captured: CapturedOutput[] = [];
  const failures: unknown[] = [];
  for (const output of outputs) {
    const retained = join(destination, output.name);
    const row: CapturedOutput = { source: output.source, retained, available: false, kind: "missing", files: [], error: null };
    captured.push(row);
    try {
      const metadata = lstatSync(output.source, { throwIfNoEntry: false });
      row.available = metadata !== undefined;
      if (metadata !== undefined) {
        row.kind = metadata.isDirectory() ? "directory" : metadata.isFile() ? "file" : metadata.isSymbolicLink() ? "symlink" : "other";
        cpSync(output.source, retained, { recursive: true, dereference: false, verbatimSymlinks: true, errorOnExist: true, force: false });
        const collect = (path: string, relative: string): void => {
          const stat = lstatSync(path);
          if (stat.isDirectory()) {
            for (const child of readdirSync(path).sort()) collect(join(path, child), relative ? `${relative}/${child}` : child);
          } else if (stat.isFile() || stat.isSymbolicLink()) {
            const bytes = stat.isSymbolicLink() ? readlinkSync(path, { encoding: "buffer" }) : readFileSync(path);
            row.files.push({ path: relative, kind: stat.isSymbolicLink() ? "symlink" : "file", bytes: bytes.byteLength, sha256: sha256(bytes) });
          }
        };
        collect(retained, "");
      }
    } catch (error: unknown) {
      row.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      failures.push(error);
    }
    try { writeJson(join(destination, "outputs.json"), captured, true); }
    catch (error: unknown) { failures.push(error); }
  }
  if (failures.length > 0) throw new AggregateError(failures, "failed to retain every produced output after attempting all outputs");
  return captured;
}

export function assertFreshTarget(target: string): void {
  assert(!existsSync(target), `target directory must be absent before a clean build: ${target}`);
}

export function retainedCommand(
  directory: string, label: string, argv: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
  save: (record: CommandEvidence) => void,
  capture?: (record: CommandEvidence) => void,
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
  const captureFailures: unknown[] = [];
  try { capture?.(record); } catch (error: unknown) { captureFailures.push(error); }
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let decoded: { status: number | null; stdout: string; stderr: string };
  try { decoded = { status: child.status, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) }; }
  catch (error: unknown) {
    if (captureFailures.length > 0) throw new AggregateError([error, ...captureFailures], "command transport failed and output capture also failed");
    throw error;
  }
  if (captureFailures.length > 0) {
    const commandFailure = child.error ?? (child.status !== 0 ? new Error(`${label}: command exited with status ${child.status}, signal ${child.signal}`) : null);
    throw new AggregateError(commandFailure === null ? captureFailures : [commandFailure, ...captureFailures], "process output capture failed");
  }
  return decoded;
}
