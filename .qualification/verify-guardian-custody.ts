/** Independent archived guardian admission. It emits no source, correctness, or custody gate. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { object, sha, strings } from "./cache-campaign-schema.ts";
import { PAYLOAD_CLOCK } from "./retained-process-guardian.ts";
import { PAYLOAD_CLOCK_ID } from "./owned-process-group.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import { parseGnuTime } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";

export interface GuardianCustodyExpected {
  rawDir: string;
  phase: string;
  payloadKind: "original-cli" | "preflight-wrapper";
  command: string[];
  supervisor: string[];
  cwd: string;
  environment: NodeJS.ProcessEnv;
  stdoutFile: string;
  stderrFile: string;
  rssFile: string | null;
  stdoutSha256: string;
  stderrSha256: string;
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  elapsedNs: number;
  maxRssBytes?: number;
  nativeOutcomePath: string;
  processCapturePath: string;
  guardianResultPath: string;
  guardianLauncherPath: string;
}
function positive(value: unknown, label: string): asserts value is number {
  assert(Number.isSafeInteger(value) && Number(value) > 0, label);
}
function record(value: unknown): Record<string, unknown> {
  object(value, "guardian proof object missing");
  return value;
}
function retained(root: string, path: string): Buffer {
  const distance = relative(root, path);
  assert(
    distance && !isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`),
    "guardian archive path escaped owner",
  );
  const stat = lstatSync(path);
  assert(
    stat.isFile() && !stat.isSymbolicLink(),
    "guardian evidence must be a regular retained file",
  );
  assert.equal(
    realpathSync(path),
    join(realpathSync(root), distance),
    "guardian evidence escaped through symlink",
  );
  assert(
    stat.size <= 32 * 1024 * 1024,
    "oversized guardian/raw evidence retained without decoding",
  );
  return readFileSync(path);
}

export function verifyGuardianCustody(
  root: string,
  expected: GuardianCustodyExpected,
  archivedRawDir = join(root, "raw", basename(expected.rawDir)),
): void {
  root = resolve(root);
  archivedRawDir = resolve(archivedRawDir);
  assert(isAbsolute(expected.rawDir) && resolve(expected.rawDir) === expected.rawDir);
  assert.equal(expected.signal, null);
  assert.equal(expected.error, null);
  assert(expected.status === 0 || expected.status === 1);
  positive(expected.elapsedNs, "row direct elapsed missing");
  const local = (name: string): string => join(archivedRawDir, name);
  const original = (name: string): string => join(expected.rawDir, name);
  const bytes = (name: string): Buffer => retained(root, local(name));
  const json = (name: string): Record<string, unknown> =>
    record(JSON.parse(strictUtf8(bytes(name))) as unknown);
  for (const [actual, name] of [
    [expected.nativeOutcomePath, "native-outcome.json"],
    [expected.processCapturePath, "process-capture.json"],
    [expected.guardianResultPath, "guardian-group-result.json"],
    [expected.guardianLauncherPath, "guardian-launcher.json"],
  ] as const)
    assert.equal(actual, original(name), "row guardian proof path differs");
  for (const path of [expected.stdoutFile, expected.stderrFile])
    assert.equal(dirname(path), expected.rawDir, "raw stream path differs");
  if (expected.rssFile !== null) assert.equal(expected.rssFile, original("gnu-time.txt"));
  const supervisor = [
    "/usr/bin/timeout",
    "--foreground",
    "--signal=TERM",
    "--kill-after=2s",
    "120s",
    ...expected.command,
  ];
  if (expected.rssFile !== null) supervisor.unshift("/usr/bin/time", "-v", "-o", expected.rssFile);
  assert.deepEqual(expected.supervisor, supervisor, "guardian production supervisor differs");
  assert(
    !Object.keys(expected.environment).some(
      (name) =>
        name.startsWith("CANON_KEY_") ||
        (expected.payloadKind !== "preflight-wrapper" && name.startsWith("VIZE_PREFLIGHT_")),
    ),
    "payload controls differ",
  );

  const request = json("guardian-request.json");
  positive(request.workDeadlineMs, "guardian absolute deadline missing");
  assert.deepEqual(
    request,
    {
      schema: 1,
      payloadKind: expected.payloadKind,
      phase: expected.phase,
      command: expected.command,
      supervisor: expected.supervisor,
      cwd: expected.cwd,
      env: expected.environment,
      stdoutFile: expected.stdoutFile,
      stderrFile: expected.stderrFile,
      rssFile: expected.rssFile,
      nativeOutcomePath: expected.nativeOutcomePath,
      groupResultPath: expected.guardianResultPath,
      spawnedPath: original("payload-spawn.json"),
      payloadBudgetMs: 130000,
      parentObserverMs: 140000,
      workDeadlineMs: request.workDeadlineMs,
    },
    "guardian request context differs",
  );
  const group = json("guardian-group-result.json");
  positive(group.pid, "guardian process-group pid missing");
  assert(group.pid > 1);
  const direct = {
    status: expected.status,
    signal: expected.signal,
    error: expected.error,
    nativeError: null,
    directClosed: true,
    pid: group.pid,
    elapsedNs: expected.elapsedNs,
    clockId: PAYLOAD_CLOCK_ID,
    residualAtClose: false,
  };
  assert.deepEqual(
    group,
    {
      schema: 1,
      ...direct,
      timeoutMs: 130000,
      executionTimeoutMs: 128000,
      cleanupReserveMs: 2000,
      finalization: { residualAtClose: false, killAttempted: false, confirmed: true, error: null },
      hookErrors: { onSpawn: null, onDirectClose: null },
      clock: PAYLOAD_CLOCK,
    },
    "guardian group/clock/outcome differs",
  );
  const native = {
    schema: 1,
    payloadKind: expected.payloadKind,
    phase: expected.phase,
    command: expected.command,
    supervisor: expected.supervisor,
    cwd: expected.cwd,
    environment: expected.environment,
    observerTimeoutMs: 140000,
    payloadBudgetMs: 130000,
    workDeadlineMs: request.workDeadlineMs,
    ...direct,
    clock: PAYLOAD_CLOCK,
    stdoutFile: expected.stdoutFile,
    stderrFile: expected.stderrFile,
    rssFile: expected.rssFile,
    rawFileDescriptors: true,
  };
  assert.deepEqual(json("native-outcome.json"), native, "native direct outcome differs");
  assert.deepEqual(
    json("payload-spawn.json"),
    { schema: 1, pid: group.pid, processGroupId: group.pid, dedicated: true },
    "guardian pid differs",
  );

  const launcher = json("guardian-launcher.json");
  strings(launcher.command, "guardian launcher command missing");
  assert.equal(launcher.command.length, 3);
  assert(
    isAbsolute(launcher.command[0]!) && basename(launcher.command[0]!) === "node",
    "guardian Node executable differs",
  );
  assert(
    isAbsolute(launcher.command[1]!) &&
      basename(dirname(launcher.command[1]!)) === ".qualification" &&
      basename(launcher.command[1]!) === "retained-process-guardian.ts",
    "guardian static script differs",
  );
  assert.equal(launcher.command[2], original("guardian-request.json"));
  const guardianEnv: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
  for (const key of ["PATH", "HOME"])
    if (expected.environment[key] !== undefined) guardianEnv[key] = expected.environment[key];
  positive(launcher.parentElapsedNs, "guardian launcher elapsed missing");
  assert(
    launcher.parentElapsedNs >= expected.elapsedNs,
    "payload elapsed cannot exceed parent launcher interval",
  );
  assert.deepEqual(
    launcher,
    {
      schema: 1,
      command: launcher.command,
      environment: guardianEnv,
      observerTimeoutMs: 140000,
      parentElapsedNs: launcher.parentElapsedNs,
      status: 0,
      signal: null,
      error: null,
      stdoutFile: original("guardian-stdout.bin"),
      stderrFile: original("guardian-stderr.bin"),
      clock: PAYLOAD_CLOCK,
    },
    "guardian launcher outcome differs",
  );
  assert.equal(bytes("guardian-stdout.bin").byteLength, 0, "unexpected guardian stdout");
  assert.equal(bytes("guardian-stderr.bin").byteLength, 0, "unexpected guardian stderr");
  assert.deepEqual(
    json("launch-intent.json"),
    {
      ...request,
      guardianLauncher: launcher.command,
      guardianEnvironment: guardianEnv,
      startupReserveMs: 10000,
      clock: PAYLOAD_CLOCK,
    },
    "guardian launch intent differs",
  );

  const stdout = bytes(basename(expected.stdoutFile)),
    stderr = bytes(basename(expected.stderrFile));
  assert.equal(sha(stdout), expected.stdoutSha256, "guardian stdout bytes differ");
  assert.equal(sha(stderr), expected.stderrSha256, "guardian stderr bytes differ");
  let rss: Record<string, unknown> | null = null;
  if (expected.rssFile !== null) {
    const raw = bytes("gnu-time.txt"),
      text = strictUtf8(raw);
    assert.equal(text.split("Maximum resident set size (kbytes):").length, 2);
    const maximum = parseGnuTime(text);
    positive(maximum, "guardian raw RSS missing");
    assert.equal(maximum, expected.maxRssBytes, "guardian RSS differs");
    rss = { path: expected.rssFile, bytes: raw.length, sha256: sha(raw), maxRssBytes: maximum };
    assert.deepEqual(json("rss-capture.json"), rss, "guardian RSS receipt differs");
  } else assert.equal(expected.maxRssBytes, undefined, "unexpected non-RSS row metric");
  assert.deepEqual(
    json("process-capture.json"),
    {
      ...native,
      guardianLauncherPath: expected.guardianLauncherPath,
      guardianResultPath: expected.guardianResultPath,
      group,
      stdout: { path: expected.stdoutFile, bytes: stdout.length, sha256: expected.stdoutSha256 },
      stderr: { path: expected.stderrFile, bytes: stderr.length, sha256: expected.stderrSha256 },
      rss,
    },
    "guardian capture/raw link differs",
  );
}
