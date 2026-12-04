/** Prospective process-only strace receipt; no unknown Callgrind dump is ignored. */
import assert from "node:assert/strict";

export interface ProcessTrace { pid: number; text: string }
export interface ProcessDump { file: string; pid: number; namedId: string | null }
export interface DumpOwnership {
  primaryPid: number;
  primaryExecs: string[];
  primaryTermination: string;
  auxiliary: { pid: number; parentPid: number; exit: number; execs: string[]; dumps: string[] }[];
}

interface Exec { path: string; argv: string[]; result: string }

function lines(text: string): string[] {
  assert(text.length > 0 && text.endsWith("\n"), "process trace is incomplete");
  const result: string[] = [];
  let pending: { syscall: string; prefix: string } | undefined;
  for (const raw of text.trimEnd().split("\n")) {
    const line = raw.replace(/^\d+\.\d+\s+/u, "");
    const resumed = /^<\.\.\. (\w+) resumed>(.*)$/u.exec(line);
    if (resumed) {
      assert(pending && pending.syscall === resumed[1], "unmatched resumed process syscall");
      result.push(pending.prefix + resumed[2]); pending = undefined;
    } else if (line.endsWith(" <unfinished ...>")) {
      assert(!pending, "nested unfinished process syscall");
      const syscall = /^(\w+)\(/u.exec(line)?.[1]; assert(syscall);
      pending = { syscall, prefix: line.slice(0, -" <unfinished ...>".length) };
    } else {
      result.push(line);
    }
  }
  assert(!pending, "unfinished process syscall at trace end");
  return result;
}

function execs(trace: string[]): Exec[] {
  assert(!trace.some((line) => line.startsWith("execveat(")), "unsupported execveat receipt");
  return trace.filter((line) => line.startsWith("execve(")).map((line) => {
    const match = /^execve\(("(?:[^"\\]|\\.)*"), (\[(?:"(?:[^"\\]|\\.)*"(?:, )?)*\]), .*\) = (.+)$/u.exec(line);
    assert(match, `unrecognized or truncated execve receipt: ${line}`);
    const path: unknown = JSON.parse(match[1] ?? "null"), argv: unknown = JSON.parse(match[2] ?? "null");
    assert(typeof path === "string" && Array.isArray(argv) && argv.every((arg: unknown) => typeof arg === "string"));
    return { path, argv: argv as string[], result: match[3] ?? "" };
  });
}

function exitStatus(trace: string[]): number {
  const exits = trace.filter((line) => line.startsWith("+++"));
  assert.equal(exits.length, 1, "process must have one terminal receipt");
  const match = /^\+\+\+ exited with (\d+) \+\+\+$/u.exec(exits[0] ?? "");
  assert(match, "signalled or incomplete process is not admissible");
  return Number(match[1]);
}

/** The caller has already retained all traces/dumps and parsed every dump strictly. */
export function authenticateDumpOwnership(
  traces: readonly ProcessTrace[], dumps: readonly ProcessDump[],
  valgrindArgv: readonly string[], primaryPidFromValgrind: number,
): DumpOwnership {
  assert(Number.isSafeInteger(primaryPidFromValgrind) && primaryPidFromValgrind > 0);
  assert.equal(valgrindArgv[0], "/usr/bin/valgrind");
  const byPid = new Map<number, string[]>();
  for (const trace of traces) {
    assert(Number.isSafeInteger(trace.pid) && trace.pid > 0 && !byPid.has(trace.pid));
    byPid.set(trace.pid, lines(trace.text));
  }
  const primary = byPid.get(primaryPidFromValgrind); assert(primary, "primary PID lacks a process trace");
  const primaryExecs = execs(primary), initial = primaryExecs[0]; assert(initial);
  assert.equal(initial.path, "/usr/bin/valgrind");
  assert.deepEqual(initial.argv, valgrindArgv);
  assert.equal(initial.result, "0");
  // Ubuntu's packaged wrapper execs $0.bin; Valgrind's launcher execs its
  // architecture-specific tool with that same argv. No later exec is ignored.
  assert.equal(primaryExecs.length, 3, "the packaged Valgrind launch chain changed");
  const launcher = primaryExecs[1], engine = primaryExecs[2]; assert(launcher && engine);
  assert.equal(launcher.path, "/usr/bin/valgrind.bin");
  assert(["/usr/libexec/valgrind/callgrind-amd64-linux", "/usr/lib/x86_64-linux-gnu/valgrind/callgrind-amd64-linux"].includes(engine.path));
  for (const entry of [launcher, engine]) {
    assert.equal(entry.result, "0");
    assert.deepEqual(entry.argv, ["/usr/bin/valgrind.bin", ...valgrindArgv.slice(1)]);
  }
  assert.equal(exitStatus(primary), 0, "primary guest failed");

  const children = new Map<number, number>();
  for (const [pid, trace] of byPid) {
    for (const line of trace) {
      if (!/^(?:clone3?|fork|vfork)\(/u.test(line)) continue;
      const created = /\)\s+=\s+(\d+)$/u.exec(line);
      if (!created) { assert(/\)\s+=\s+-1 [A-Z0-9_]+ \([^\n]*\)$/u.test(line), "unrecognized process creation"); continue; }
      const child = Number(created[1]);
      assert(!children.has(child), "duplicate child creation receipt"); children.set(child, pid);
    }
  }
  assert.equal(byPid.size, children.size + 1, "unrooted or missing process trace");
  const primaryTermination = dumps.filter((dump) => dump.pid === primaryPidFromValgrind && dump.namedId === null);
  assert.equal(primaryTermination.length, 1, "primary requires exactly one zero termination dump");
  assert(dumps.some((dump) => dump.pid === primaryPidFromValgrind && dump.namedId !== null), "primary named windows are missing");
  const auxiliary: DumpOwnership["auxiliary"] = [];
  assert(children.size <= 1, "the pinned Criterion version query may create at most one auxiliary process");
  for (const [pid, trace] of byPid) {
    if (pid === primaryPidFromValgrind) continue;
    const parentPid = children.get(pid); assert.equal(parentPid, primaryPidFromValgrind, "auxiliary is not a direct guest child");
    const attempts = execs(trace); assert(attempts.length > 0, "auxiliary lacks an actual exec receipt");
    assert.equal(attempts.length, 1, "the authenticated installed version query must exec once");
    for (const attempt of attempts) {
      assert.equal(attempt.path, "/usr/bin/gnuplot", "unknown auxiliary executable");
      assert.deepEqual(attempt.argv, ["gnuplot", "--version"], "auxiliary is not the pinned Criterion version query");
      assert.equal(attempt.result, "0", "the version query must actually exec successfully");
    }
    const exit = exitStatus(trace); assert.equal(exit, 0, "unexpected version-query exit");
    const owned = dumps.filter((dump) => dump.pid === pid);
    assert(owned.length <= 1 && owned.every((dump) => dump.namedId === null), "auxiliary produced named or duplicate dumps");
    auxiliary.push({ pid, parentPid: primaryPidFromValgrind, exit, execs: attempts.map((attempt) => attempt.path), dumps: owned.map((dump) => dump.file) });
  }
  for (const dump of dumps) assert(byPid.has(dump.pid), `dump ${dump.file} has no authenticated process trace`);
  const termination = primaryTermination[0]; assert(termination);
  return { primaryPid: primaryPidFromValgrind, primaryExecs: primaryExecs.map((entry) => entry.path), primaryTermination: termination.file, auxiliary };
}
