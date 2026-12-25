/** Complete process observations for published-package experiments. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";

import { retainDiagnosticPacket } from "./typecheck-cold-pair-packets.ts";
import {
  parseGnuTime,
  GNU_TIME_FORMAT,
  parseHostRun,
  type Diagnostic,
} from "./typecheck-corpus-pair-parse.ts";
import type { MapperProcessProject } from "./public-mapper-process-fixture.ts";

export function observePublicCommand(
  command: string[],
  cwd: string,
  out: string,
  build: string,
  tag: string,
  phase: "seed" | "cold" | "warm",
  timed = false,
  env: NodeJS.ProcessEnv = process.env,
  deadlineMs = 600_000,
) {
  assert(command.length > 0);
  mkdirSync(join(out, "invocations"), { recursive: true });
  const scratch = mkdtempSync(join(out, "invocations", "run-"));
  const metrics = join(scratch, "time.txt");
  if (timed) assert.equal(process.platform, "linux", "timed public pairs require GNU time");
  assert(Number.isInteger(deadlineMs) && deadlineMs > 0 && deadlineMs <= 600_000);
  const limitS = deadlineMs / 1000;
  // coreutils timeout inside GNU time stops the whole mapper process tree;
  // spawnSync's own timeout is only a backstop.
  const executable = timed ? "/usr/bin/time" : command[0]!;
  const args = timed
    ? [
        "-q",
        "-f",
        GNU_TIME_FORMAT,
        "-o",
        metrics,
        "/usr/bin/timeout",
        "-k",
        "30",
        String(limitS),
        ...command,
      ]
    : command.slice(1);
  const start = performance.now();
  const result = spawnSync(executable, args, {
    cwd,
    env,
    maxBuffer: 128 * 1024 * 1024,
    timeout: (timed ? limitS + 120 : limitS) * 1000,
  });
  const wallMs = performance.now() - start;
  // Retain even failed or truncated producers before validating their result.
  const stdout = result.stdout ?? Buffer.alloc(0);
  const stderr = result.stderr ?? Buffer.alloc(0);
  const packet = retainDiagnosticPacket(
    out,
    {
      build,
      command,
      cwd,
      cacheTag: tag,
      phase,
      exitCode: result.status ?? -1,
      stderrSource: "process",
    },
    stdout,
    stderr,
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.notEqual(result.status, null);
  const time = timed ? parseGnuTime(readFileSync(metrics, "utf8")) : undefined;
  if (time) assert.equal(time.status, result.status);
  return { status: result.status!, stdout, stderr, wallMs, time, packet };
}

export function mapperProcessEnvironment(root: string) {
  return {
    ...process.env,
    VIZE_CANON_CACHE_ROOT: join(root, ".canon-cache"),
    XDG_CACHE_HOME: join(root, ".xdg-cache"),
  };
}

export function projectDiagnostics(diagnostics: Diagnostic[], directory: string, root: string) {
  return diagnostics.map((row) => {
    const file = isAbsolute(row[0]) ? row[0] : join(directory, row[0]);
    const location = relative(root, file).replaceAll("\\", "/");
    return [location, ...row.slice(1)] as Diagnostic;
  });
}

export function observeMapperProcess(
  executable: string,
  root: string,
  project: MapperProcessProject,
  out: string,
  build: string,
  tag: string,
  phase: "seed" | "cold" | "warm",
) {
  const directory = join(root, dirname(project.config));
  const command = [
    executable,
    "--noEmit",
    "--runExternalCode",
    "--extendedDiagnostics",
    "--pretty",
    "false",
    "-p",
    join(root, project.config),
  ];
  const observed = observePublicCommand(
    command,
    directory,
    out,
    build,
    tag,
    phase,
    true,
    mapperProcessEnvironment(root),
  );
  const parsed = parseHostRun(
    {
      status: observed.status,
      stdout: observed.stdout.toString("utf8"),
      stderr: observed.stderr.toString("utf8"),
    },
    directory,
  );
  return {
    project: project.id,
    ...observed,
    diagnostics: projectDiagnostics(parsed.diagnostics, directory, root),
    stats: parsed.stats,
  };
}
