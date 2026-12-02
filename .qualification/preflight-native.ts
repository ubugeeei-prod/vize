#!/usr/bin/env node
/** Untimed native preflight integrity capture, before the common observer removes its roots. */
import assert from "node:assert/strict";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  statSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  binaryIdentity,
  cacheWitness,
  type BinaryIdentity,
  type CacheWitness,
} from "./cache-campaign-cache.ts";
import { packet } from "./cache-campaign-packet.ts";
import {
  RetentionStore,
  retainWitnessManifest,
  verifyWitnessRetention,
  type ManifestReference,
} from "./cache-campaign-retention.ts";
import { sha, type Lane, type Role } from "./cache-campaign-schema.ts";
import { runOwnedProcess, type GroupResult } from "./owned-process-group.ts";

export interface PreflightNativeOptions {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  retention: string;
  role: Role;
  lane: Lane;
  /** Explicit typed-transport tests only. Production main has no override channel. */
  testTimeoutMs?: number;
}
export interface PreflightNativeResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: Buffer;
  stderr: Buffer;
  exitCode: number;
  receiptPath: string;
  refusal: string | null;
}
interface StreamReference {
  path: string;
  bytes: number;
  sha256: string;
}
interface PreflightReceipt {
  schema: 1;
  scope: "untimed-native-preflight-integrity-only";
  role: Role;
  lane: Lane;
  actualCommand: { executable: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv };
  binaryBefore: BinaryIdentity | null;
  binaryAfter: BinaryIdentity | null;
  cacheRoot: string | null;
  before: CacheWitness | null;
  after: CacheWitness | null;
  beforeManifest: ManifestReference | null;
  afterManifest: ManifestReference | null;
  stdout: StreamReference;
  stderr: StreamReference;
  nativeStatus: number | null;
  nativeSignal: NodeJS.Signals | null;
  nativeError: string | null;
  supervisor: SupervisorReceipt | null;
  exitCode: number;
  refusal: string | null;
  fullPacket: {
    fileCount: number;
    errorCount: number;
    warningCount: number;
    programs: number;
  } | null;
}
interface SupervisorReceipt {
  executable: string;
  args: string[];
  scope: "dedicated-child-process-group; wrapper excluded" | "test-only-direct-child";
  productionCompatible: boolean;
  testTimeoutOverride: boolean;
  innerTimeoutMs: number;
  killAfterMs: 2000;
  observerTimeoutMs: number;
  processGroupId: number | null;
  status: number | null;
  signal: NodeJS.Signals | null;
  observerExpired: boolean;
  error: string | null;
  groupCleanupError: string | null;
  group: GroupResult;
}

function overlaps(left: string, right: string): boolean {
  const contains = (parent: string, child: string): boolean => {
    const distance = relative(parent, child);
    return (
      distance === "" ||
      (!isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`))
    );
  };
  return contains(left, right) || contains(right, left);
}
function physicalTarget(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    assert.notEqual(parent, path, "retention has no existing ancestor");
    return join(physicalTarget(parent), relative(parent, path));
  }
}
function cacheOwner(env: NodeJS.ProcessEnv, cwd: string, retention: string): string {
  const canonical = env.VIZE_CANON_CACHE_ROOT;
  assert(canonical && isAbsolute(canonical), "explicit absolute Canon cache required");
  const root = realpathSync(dirname(canonical));
  assert(!overlaps(root, cwd), "preflight cache must be physically outside cwd");
  assert(!overlaps(root, retention), "preflight cache must be physically outside retention");
  for (const [name, leaf] of [
    ["VIZE_CANON_CACHE_ROOT", "canon"],
    ["XDG_CACHE_HOME", "xdg"],
    ["TMPDIR", "tmp"],
    ["TMP", "tmp"],
    ["TEMP", "tmp"],
  ] as const) {
    const value = env[name];
    assert(value && isAbsolute(value), `explicit absolute ${name} required`);
    assert.equal(
      resolve(value),
      join(root, leaf),
      "supported roots must share the common fresh owner",
    );
    assert.equal(realpathSync(value), join(root, leaf), "supported root contains a symlink");
  }
  return root;
}
function stream(path: string, data: Buffer): StreamReference {
  if (existsSync(path))
    assert.deepEqual(readFileSync(path), data, "preopened native stream changed");
  else writeFileSync(path, data, { flag: "wx" });
  return { path, bytes: data.byteLength, sha256: sha(data) };
}

interface TransportResult {
  stdout: Buffer;
  stderr: Buffer;
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  observerExpired: boolean;
  processGroupId: number | null;
  groupCleanupError: string | null;
  group: GroupResult;
}
async function runTransport(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  observerTimeoutMs: number,
  raw: string,
): Promise<TransportResult> {
  const stdoutPath = join(raw, "stdout.json"),
    stderrPath = join(raw, "stderr.txt");
  const stdoutFd = openSync(stdoutPath, "wx", 0o600);
  let stderrFd: number | undefined;
  try {
    stderrFd = openSync(stderrPath, "wx", 0o600);
    const group = await runOwnedProcess(executable, args, {
      cwd,
      env,
      timeoutMs: observerTimeoutMs,
      stdoutFd,
      stderrFd,
      onSpawn: (pid) =>
        writeFileSync(
          join(raw, "preflight-group-started.json"),
          JSON.stringify({ processGroupId: pid }) + "\n",
          { flag: "wx" },
        ),
      onDirectClose: (outcome) =>
        writeFileSync(
          join(raw, "preflight-direct-outcome.json"),
          JSON.stringify({ command: [executable, ...args], cwd, env, ...outcome }, null, 2) + "\n",
          { flag: "wx" },
        ),
    });
    writeFileSync(
      join(raw, "preflight-group-finalization.json"),
      JSON.stringify(group, null, 2) + "\n",
      { flag: "wx" },
    );
    assert(
      statSync(stdoutPath).size <= 32 * 1024 * 1024 &&
        statSync(stderrPath).size <= 32 * 1024 * 1024,
      "oversized native raw files retained without decoding",
    );
    return {
      stdout: readFileSync(stdoutPath),
      stderr: readFileSync(stderrPath),
      status: group.status,
      signal: group.signal,
      error: group.error,
      observerExpired: group.error?.startsWith("ETIMEDOUT") ?? false,
      processGroupId: group.pid,
      groupCleanupError: group.finalization.error,
      group,
    };
  } finally {
    closeSync(stdoutFd);
    if (stderrFd !== undefined) closeSync(stderrFd);
  }
}

export async function runPreflightNative(
  options: PreflightNativeOptions,
): Promise<PreflightNativeResult> {
  assert(isAbsolute(options.retention), "preflight retention path must be absolute");
  assert(options.role === "base" || options.role === "head");
  if (options.testTimeoutMs !== undefined)
    assert(
      Number.isSafeInteger(options.testTimeoutMs) &&
        options.testTimeoutMs > 0 &&
        options.testTimeoutMs <= 10000,
      "short typed test bound required",
    );
  assert(
    options.lane === "check-1" ||
      options.lane === "check-max" ||
      options.lane === "check-1-advisory",
  );
  const cwd = realpathSync(options.cwd),
    prospectiveRetention = physicalTarget(resolve(options.retention));
  assert(!overlaps(cwd, prospectiveRetention), "retention must be physically outside native cwd");
  if (options.env.VIZE_CANON_CACHE_ROOT)
    assert(
      !overlaps(physicalTarget(dirname(options.env.VIZE_CANON_CACHE_ROOT)), prospectiveRetention),
      "cache must be physically outside retention before writing evidence",
    );
  mkdirSync(options.retention, { recursive: true });
  const retention = realpathSync(options.retention);
  const rawParent = join(retention, "raw");
  mkdirSync(rawParent, { recursive: true });
  const raw = mkdtempSync(join(rawParent, `${options.lane}-${options.role}-`));
  const store = new RetentionStore(retention),
    receiptPath = join(raw, "invocation.json");
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(options.env).filter(
      ([key]) => !key.startsWith("VIZE_PREFLIGHT_") && !key.startsWith("CANON_KEY_"),
    ),
  );
  let binary = options.binary,
    binaryBefore: BinaryIdentity | null = null,
    binaryAfter: BinaryIdentity | null = null;
  let root: string | null = null,
    before: CacheWitness | null = null,
    after: CacheWitness | null = null;
  let beforeManifest: ManifestReference | null = null,
    afterManifest: ManifestReference | null = null;
  let stdout: Buffer = Buffer.alloc(0),
    stderr: Buffer = Buffer.alloc(0);
  let status: number | null = null,
    signal: NodeJS.Signals | null = null,
    nativeError: string | null = null,
    refusal: string | null = null;
  let fullPacket: PreflightReceipt["fullPacket"] = null;
  let supervisor: SupervisorReceipt | null = null;
  let stdoutReference: StreamReference | null = null,
    stderrReference: StreamReference | null = null;
  try {
    root = cacheOwner(env, cwd, retention);
    before = cacheWitness(root, store);
    beforeManifest = retainWitnessManifest(store, raw, "before", root, before);
    assert.deepEqual(
      readdirSync(root).sort(),
      ["canon", "tmp", "xdg"],
      "unexpected common cache children",
    );
    assert.deepEqual(
      before,
      { receipts: [], buildInfo: [] },
      "native preflight cache was not genuinely empty",
    );
    for (const leaf of ["canon", "xdg", "tmp"])
      assert.deepEqual(
        readdirSync(join(root, leaf)),
        [],
        "native preflight cache was not genuinely empty",
      );
    binary = realpathSync(options.binary);
    binaryBefore = binaryIdentity(binary);
    const linuxTimeout = process.platform === "linux" && existsSync("/usr/bin/timeout");
    const innerTimeoutMs = options.testTimeoutMs ?? 110000;
    const observerTimeoutMs = options.testTimeoutMs === undefined ? 115000 : innerTimeoutMs + 250;
    const executable = linuxTimeout ? "/usr/bin/timeout" : binary;
    const args = linuxTimeout
      ? [
          "--foreground",
          "--signal=TERM",
          "--kill-after=2s",
          `${innerTimeoutMs / 1000}s`,
          binary,
          ...options.args,
        ]
      : [...options.args];
    const child = await runTransport(executable, args, cwd, env, observerTimeoutMs, raw);
    stdout = child.stdout;
    stderr = child.stderr;
    status = child.status;
    signal = child.signal;
    nativeError = child.error;
    const observerExpired = child.observerExpired;
    supervisor = {
      executable,
      args,
      scope:
        process.platform === "win32"
          ? "test-only-direct-child"
          : "dedicated-child-process-group; wrapper excluded",
      productionCompatible: linuxTimeout,
      testTimeoutOverride: options.testTimeoutMs !== undefined,
      innerTimeoutMs,
      killAfterMs: 2000,
      observerTimeoutMs,
      processGroupId: child.processGroupId,
      status,
      signal,
      observerExpired,
      error: nativeError,
      groupCleanupError: child.groupCleanupError,
      group: child.group,
    };
    stdoutReference = stream(join(raw, "stdout.json"), stdout);
    stderrReference = stream(join(raw, "stderr.txt"), stderr);
    writeFileSync(
      join(raw, "native-transport.json"),
      `${JSON.stringify({ actualCommand: { executable: binary, args: options.args, cwd, env }, binaryBefore, supervisor, stdout: stdoutReference, stderr: stderrReference }, null, 2)}\n`,
      { flag: "wx" },
    );
    assert.equal(child.group.directClosed, true);
    assert.equal(
      child.group.finalization.confirmed,
      true,
      "native group unresolved; preserve cache without snapshot",
    );
    after = cacheWitness(root, store);
    afterManifest = retainWitnessManifest(store, raw, "after", root, after);
    binaryAfter = binaryIdentity(binary);
    assert.deepEqual(binaryAfter, binaryBefore, "actual native executable changed");
    assert(
      !observerExpired && !(linuxTimeout && status === 124),
      "native preflight supervisor timeout; partial bytes retained",
    );
    assert.equal(nativeError, null, "native child could not run");
    assert.equal(signal, null, "native child signaled");
    verifyWitnessRetention(retention, after);
    assert(
      after.receipts.length > 0 && after.buildInfo.length > 0,
      "actual native build-info bytes missing",
    );
    const value = packet(stdout);
    assert.equal(
      status,
      value.errorCount ? 1 : 0,
      "native exit differs from its complete JSON packet",
    );
    fullPacket = {
      fileCount: value.fileCount,
      errorCount: value.errorCount,
      warningCount: value.warningCount,
      programs: value.programs.length,
    };
  } catch (error: unknown) {
    refusal = error instanceof Error ? error.message : String(error);
  }
  stdoutReference ??= stream(join(raw, "stdout.json"), stdout);
  stderrReference ??= stream(join(raw, "stderr.txt"), stderr);
  const exitCode = refusal === null ? (status ?? 2) : 2;
  const receipt: PreflightReceipt = {
    schema: 1,
    scope: "untimed-native-preflight-integrity-only",
    role: options.role,
    lane: options.lane,
    actualCommand: { executable: binary, args: [...options.args], cwd, env },
    binaryBefore,
    binaryAfter,
    cacheRoot: root,
    before,
    after,
    beforeManifest,
    afterManifest,
    stdout: stdoutReference,
    stderr: stderrReference,
    nativeStatus: status === 0 || status === 1 ? status : null,
    nativeSignal: supervisor?.productionCompatible ? null : signal,
    nativeError,
    supervisor,
    exitCode,
    refusal,
    fullPacket,
  };
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx" });
  return { status, signal, stdout, stderr, exitCode, receiptPath, refusal };
}

async function main(): Promise<void> {
  assert(
    process.platform === "linux" && existsSync("/usr/bin/timeout"),
    "production preflight requires Linux GNU timeout supervision",
  );
  const binary = process.env.VIZE_PREFLIGHT_BINARY,
    retention = process.env.VIZE_PREFLIGHT_RETENTION,
    role = process.env.VIZE_PREFLIGHT_ROLE,
    lane = process.env.VIZE_PREFLIGHT_LANE;
  assert(
    binary &&
      retention &&
      (role === "base" || role === "head") &&
      (lane === "check-1" || lane === "check-max" || lane === "check-1-advisory"),
    "explicit preflight binary/retention/role/lane controls required",
  );
  const result = await runPreflightNative({
    binary,
    retention,
    role,
    lane,
    args: process.argv.slice(2),
    cwd: process.cwd(),
    env: process.env,
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error: unknown) {
    process.stderr.write(
      `preflight observer refused; keep original cache root: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}
