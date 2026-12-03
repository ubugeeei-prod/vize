/** Prospective observer custody. Historical pinned cache helpers remain untouched. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TRANSACTIONAL_CACHE_POLICY = {
  id: "per-invocation-supported-roots-verified-custody-v1",
  roots: ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR", "TMP", "TEMP"],
  initialState: "new empty roots for each invocation; no lane or side reuse",
  boundary: "physical cache parent outside invocation cwd; witness outside actual roots",
  home: "preserved; owner never mutates process environment",
  lifecycle:
    "native work quiescent before sealed capture; remove only after verified complete custody and successful run",
  limits: "OS page cache and caches outside these supported roots are not excluded",
} as const;
export type CacheEnvironment = {
  VIZE_CANON_CACHE_ROOT: string;
  XDG_CACHE_HOME: string;
  TMPDIR: string;
  TMP: string;
  TEMP: string;
};
export type ErrorDetail = { name: string; message: string; stack?: string };
export type CacheIssue = { stage: string; path: string | null; error: ErrorDetail };
export type NativeFile = {
  root: string;
  path: string;
  bytes: number;
  sha256: string;
  key: string | null;
};
export type LinkCustody = {
  targetBase64: string;
  targetBytes: number;
  targetSha256: string;
  targetReadbackSha256: string;
  before: {
    dev: number;
    ino: number;
    mode: number;
    size: number;
    mtimeMs: number;
    ctimeMs: number;
  };
  after: { dev: number; ino: number; mode: number; size: number; mtimeMs: number; ctimeMs: number };
  followsTarget: false;
  descendantsVisited: false;
  nativeWitnessCredit: 0;
};
export type CacheMember = {
  root: string;
  path: string;
  kind: "file" | "directory" | "symlink" | "unknown";
  state: "copied-verified" | "directory-visited" | "symlink-recorded" | "capture-failed";
  bytes?: number;
  sha256?: string;
  copy?: string;
  quarantine?: string;
  target?: string;
  link?: LinkCustody;
  error?: ErrorDetail;
  receiptError?: ErrorDetail;
};
export type CaptureReport = {
  root: string;
  cacheRootIdentity: { dev: number; ino: number; mode: number };
  owner: string;
  pass: number;
  inventoryPath: string | null;
  files: CacheMember[];
  nativeFiles: NativeFile[];
  nativeNamedSymlinks: string[];
  captureErrors: CacheIssue[];
  complete: boolean;
};
export type TerminalReport = CaptureReport & {
  policy: typeof TRANSACTIONAL_CACHE_POLICY;
  cwdPhysical: string;
  roots: CacheEnvironment;
  checkpoints: unknown[];
  originalRunError: ErrorDetail | null;
  forcedFailures: ErrorDetail[];
  cleanupErrors: CacheIssue[];
  removed: boolean;
  preserved: boolean;
  homePreserved: boolean;
  receiptPaths: string[];
  pendingOracle: boolean;
  nativeWork: number;
  phase: TransactionalCache["phase"];
};
export type TransactionalCache = {
  readonly root: string;
  readonly cwdPhysical: string;
  readonly env: CacheEnvironment;
  readonly owner: string;
  readonly phase: "open" | "sealed" | "pending-oracle" | "closed";
  beginNativeWork(): () => void;
  checkpoint(outcome: unknown): void;
  markFailed(reason: unknown): void;
  capture(): Promise<CaptureReport>;
};
/** Deterministic observer fault seams; never read from product environment or CLI flags. */
export type CacheControlHooks = {
  beforeRead?: (source: string) => void;
  afterRead?: (source: string) => void;
  beforeCopy?: (source: string, destination: string) => void;
  afterCopy?: (source: string, destination: string) => void;
  beforeReceipt?: (destination: string, kind: string) => void;
  beforeCleanup?: (root: string) => void;
};
type Options = {
  cwd: string;
  owner: string;
  onRegister?: (cache: TransactionalCache) => void;
  controls?: CacheControlHooks;
  preserveSuccess?: boolean;
};
const active = new Map<string, TransactionalCache>();
const pending = new Map<
  string,
  { verify(): Promise<void>; finish(allowCleanup: boolean, reason?: unknown): Promise<void> }
>();
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const detail = (error: unknown): ErrorDetail =>
  error instanceof Error
    ? { name: error.name, message: error.message, ...(error.stack ? { stack: error.stack } : {}) }
    : { name: typeof error, message: String(error) };
function outside(root: string, candidate: string): boolean {
  const distance = path.relative(root, candidate);
  return path.isAbsolute(distance) || distance === ".." || distance.startsWith(`..${path.sep}`);
}
function sameIdentity(before: fs.Stats, after: fs.Stats): void {
  assert.equal(after.dev, before.dev, "cache identity device");
  assert.equal(after.ino, before.ino, "cache identity inode");
  assert.equal(after.mode, before.mode, "cache identity mode");
  assert.equal(after.size, before.size, "cache identity size");
  assert.equal(after.mtimeMs, before.mtimeMs, "cache identity mtime");
  assert.equal(after.ctimeMs, before.ctimeMs, "cache identity ctime");
}
/** Inspect the link object only; never resolve, stat, open or enumerate its target. */
export function captureLinkLiteral(file: string, expected?: fs.Stats): LinkCustody {
  const before = fs.lstatSync(file);
  assert(before.isSymbolicLink());
  if (expected) sameIdentity(expected, before);
  const target = fs.readlinkSync(file, { encoding: "buffer" });
  sameIdentity(before, fs.lstatSync(file));
  const readback = fs.readlinkSync(file, { encoding: "buffer" }),
    after = fs.lstatSync(file);
  sameIdentity(before, after);
  assert.deepEqual(readback, target);
  assert.equal(target.length, before.size);
  const identity = (stat: fs.Stats) => ({
    dev: stat.dev,
    ino: stat.ino,
    mode: stat.mode,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
  });
  return {
    targetBase64: target.toString("base64"),
    targetBytes: target.length,
    targetSha256: digest(target),
    targetReadbackSha256: digest(readback),
    before: identity(before),
    after: identity(after),
    followsTarget: false,
    descendantsVisited: false,
    nativeWitnessCredit: 0,
  };
}
function safeRelative(local: string): void {
  assert(
    local !== "" &&
      !path.isAbsolute(local) &&
      !local.split(path.sep).some((part) => part === ".." || part === "."),
  );
}
/** Never follow an artifact hierarchy symlink while creating custody destinations. */
function ownedDirectories(owner: string, directory: string): void {
  assert(directory === owner || !outside(owner, directory));
  const relative = path.relative(owner, directory);
  let current = owner;
  const check = (file: string) => {
    const info = fs.lstatSync(file);
    assert(info.isDirectory() && !info.isSymbolicLink(), `unsafe custody directory ${file}`);
  };
  check(current);
  for (const name of relative.split(path.sep).filter(Boolean)) {
    assert(name !== "." && name !== "..");
    current = path.join(current, name);
    try {
      fs.mkdirSync(current, { mode: 0o700 });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    check(current);
  }
}
function readStable(file: string, controls?: CacheControlHooks): Buffer {
  controls?.beforeRead?.(file);
  const named = fs.lstatSync(file);
  assert(named.isFile() && !named.isSymbolicLink());
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = fs.fstatSync(descriptor);
    assert(before.isFile());
    sameIdentity(named, before);
    const bytes = fs.readFileSync(descriptor);
    controls?.afterRead?.(file);
    sameIdentity(before, fs.fstatSync(descriptor));
    sameIdentity(before, fs.lstatSync(file));
    assert.equal(bytes.length, before.size);
    return bytes;
  } finally {
    fs.closeSync(descriptor);
  }
}
function writeVerified(owner: string, destination: string, bytes: Buffer): void {
  ownedDirectories(owner, path.dirname(destination));
  const descriptor = fs.openSync(
    destination,
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW,
    0o600,
  );
  let identity: fs.Stats;
  try {
    fs.writeFileSync(descriptor, bytes);
    fs.fsyncSync(descriptor);
    identity = fs.fstatSync(descriptor);
    assert(identity.isFile());
  } finally {
    fs.closeSync(descriptor);
  }
  const actual = readStable(destination);
  sameIdentity(identity, fs.lstatSync(destination));
  assert.equal(actual.length, bytes.length);
  assert.equal(digest(actual), digest(bytes), "custody write readback");
}
function serializable(value: unknown): unknown {
  // Checkpoint metadata is preserved in full. Refuse lossy JSON conversion of undefined,
  // non-finite numbers, functions, BigInt, cycles, or non-plain host objects.
  const seen = new Set<object>();
  const visit = (current: unknown): void => {
    if (current === null || typeof current === "string" || typeof current === "boolean") return;
    if (typeof current === "number") {
      assert(Number.isFinite(current));
      return;
    }
    assert(typeof current === "object");
    assert(!seen.has(current), "cyclic checkpoint");
    seen.add(current);
    if (Array.isArray(current)) current.forEach(visit);
    else {
      assert(
        Object.getPrototypeOf(current) === Object.prototype ||
          Object.getPrototypeOf(current) === null,
      );
      Object.values(current).forEach(visit);
    }
    seen.delete(current);
  };
  visit(value);
  const encoded = JSON.stringify(value);
  assert(typeof encoded === "string");
  const result: unknown = JSON.parse(encoded);
  return result;
}
export class TransactionalCacheError extends AggregateError {
  readonly report: TerminalReport;
  readonly originalRunError: unknown;
  constructor(report: TerminalReport, originalRunError: unknown, errors: unknown[]) {
    super(
      errors,
      "transactional cache custody failed; actual owner retained unless fully verified cleanup had completed",
      { cause: originalRunError },
    );
    this.name = "TransactionalCacheError";
    this.report = report;
    this.originalRunError = originalRunError;
  }
}
export function activeTransactionalOwners(): readonly TransactionalCache[] {
  return [...active.values()];
}
/** Called only after the external semantic oracle and full raw comparisons succeed. */
export async function releaseVerifiedTransactionalOwners(roots: string[]): Promise<void> {
  assert.equal(new Set(roots).size, roots.length, "pending owner roots must be unique");
  const owners = roots.map((root) => {
    const owner = pending.get(root);
    assert(owner, `unknown pending oracle owner ${root}`);
    return owner;
  });
  const verified = await Promise.allSettled(owners.map((owner) => owner.verify()));
  const failed = verified.filter((row) => row.status === "rejected");
  const reason = failed.length
    ? new AggregateError(
        failed.map((row) => row.reason),
        "external oracle custody verification failed; entire pending cohort retained",
      )
    : undefined;
  const finished = await Promise.allSettled(
    owners.map((owner) => owner.finish(reason === undefined, reason)),
  );
  const errors: unknown[] = [
    ...failed.map((row) => row.reason),
    ...finished.flatMap((row) => (row.status === "rejected" ? [row.reason] : [])),
  ];
  if (errors.length)
    throw new AggregateError(
      errors,
      "pending oracle cache release failed; incomplete owners retained",
    );
}
/** Caller must first kill and join native groups. Active-work tokens refuse live capture. */
export async function preserveActiveTransactionalOwners(reason: unknown): Promise<CaptureReport[]> {
  const owners = activeTransactionalOwners();
  for (const owner of owners) owner.markFailed(reason);
  return await Promise.all(owners.map((owner) => owner.capture()));
}
export async function withTransactionalCache<T>(
  options: Options,
  run: (cache: TransactionalCache) => Promise<T>,
): Promise<T> {
  const cwdPhysical = fs.realpathSync(options.cwd),
    parent = fs.realpathSync(os.tmpdir()),
    home = process.env.HOME;
  assert(outside(cwdPhysical, parent), "physical cache parent must be outside invocation cwd");
  const requestedOwner = path.resolve(options.owner);
  fs.mkdirSync(path.dirname(requestedOwner), { recursive: true });
  const ownerParent = fs.realpathSync(path.dirname(requestedOwner)),
    owner = path.join(ownerParent, path.basename(requestedOwner));
  assert(!fs.existsSync(owner), "new custody owner");
  fs.mkdirSync(owner, { mode: 0o700 });
  const root = fs.mkdtempSync(path.join(parent, "vize-observer-cache-"));
  const rootIdentity = fs.lstatSync(root);
  const cacheRootIdentity = {
    dev: rootIdentity.dev,
    ino: rootIdentity.ino,
    mode: rootIdentity.mode,
  };
  assert(outside(root, owner), "physical witness must survive outside disposable roots");
  const env: CacheEnvironment = {
    VIZE_CANON_CACHE_ROOT: path.join(root, "canon"),
    XDG_CACHE_HOME: path.join(root, "xdg"),
    TMPDIR: path.join(root, "tmp"),
    TMP: path.join(root, "tmp"),
    TEMP: path.join(root, "tmp"),
  };
  const captureErrors: CacheIssue[] = [],
    cleanupErrors: CacheIssue[] = [],
    forcedFailures: ErrorDetail[] = [],
    checkpoints: unknown[] = [],
    receiptPaths: string[] = [];
  const forcedReasons: unknown[] = [];
  const errorObjects: unknown[] = [];
  let phase: TransactionalCache["phase"] = "open",
    nativeWork = 0,
    nativeGeneration = 0,
    checkpointGeneration = 0,
    pass = 0,
    checkpointIndex = 0,
    recoveryIndex = 0;
  let latest: CaptureReport | null = null,
    originalRunError: unknown,
    runFailed = false;
  function issue(stage: string, file: string | null, error: unknown, cleanup = false): void {
    (cleanup ? cleanupErrors : captureErrors).push({ stage, path: file, error: detail(error) });
    errorObjects.push(error);
  }
  function persist(destination: string, kind: string, value: () => unknown): string | null {
    try {
      options.controls?.beforeReceipt?.(destination, kind);
      writeVerified(owner, destination, Buffer.from(`${JSON.stringify(value(), null, 2)}\n`));
      receiptPaths.push(destination);
      return destination;
    } catch (error) {
      issue(`receipt:${kind}`, destination, error);
      const fallback = path.join(
        ownerParent,
        `cache-recovery-${path.basename(root)}-${String(recoveryIndex++).padStart(3, "0")}.json`,
      );
      try {
        // Independent flat parent receipt survives a broken normal inventory hierarchy.
        writeVerified(ownerParent, fallback, Buffer.from(`${JSON.stringify(value(), null, 2)}\n`));
        receiptPaths.push(fallback);
        return fallback;
      } catch (secondary) {
        issue(`recovery-receipt:${kind}`, fallback, secondary);
        return null;
      }
    }
  }
  function locator(): unknown {
    return {
      policy: TRANSACTIONAL_CACHE_POLICY,
      root,
      cacheRootIdentity,
      owner,
      cwdPhysical,
      roots: env,
      phase,
      nativeWork,
      homePreserved: process.env.HOME === home,
      checkpoints,
      originalRunError: runFailed ? detail(originalRunError) : null,
      captureErrors,
      cleanupErrors,
      forcedFailures,
      receiptPaths,
    };
  }
  const cache: TransactionalCache = {
    root,
    cwdPhysical,
    env,
    owner,
    get phase() {
      return phase;
    },
    beginNativeWork() {
      assert.equal(phase, "open", "native work is forbidden after sealed capture");
      nativeWork++;
      nativeGeneration++;
      let settled = false;
      return () => {
        assert(!settled, "native work settles once");
        settled = true;
        nativeWork--;
      };
    },
    checkpoint(outcome: unknown) {
      assert(phase !== "closed");
      let value: unknown;
      try {
        value = serializable(outcome);
      } catch (error) {
        issue("checkpoint-encoding", null, error);
        value = { refusedCheckpoint: detail(error) };
      }
      checkpoints.push(value);
      checkpointGeneration = nativeGeneration;
      persist(
        path.join(owner, `native-outcome-${String(checkpointIndex++).padStart(3, "0")}.json`),
        "native-outcome",
        () => ({ ...locatorObject(), outcome: value }),
      );
    },
    markFailed(reason: unknown) {
      assert(phase !== "closed");
      forcedReasons.push(reason);
      forcedFailures.push(detail(reason));
      persist(
        path.join(owner, `forced-${String(checkpointIndex++).padStart(3, "0")}.json`),
        "forced",
        locator,
      );
    },
    async capture() {
      assert(phase !== "closed", "closed owner cannot be captured");
      if (phase === "open") phase = "sealed";
      const currentPass = pass++,
        files: CacheMember[] = [],
        nativeFiles: NativeFile[] = [],
        nativeNamedSymlinks: string[] = [];
      const captureDirectory = path.join(owner, "captures", String(currentPass).padStart(3, "0"));
      let trustworthyRoot = true;
      try {
        const actual = fs.lstatSync(root);
        assert(actual.isDirectory() && !actual.isSymbolicLink());
        assert.equal(actual.dev, rootIdentity.dev);
        assert.equal(actual.ino, rootIdentity.ino);
        assert.equal(actual.mode, rootIdentity.mode);
        assert.equal(
          fs.realpathSync(root),
          root,
          "cache owner physical identity cannot be replaced",
        );
      } catch (error) {
        trustworthyRoot = false;
        issue("owner-root-identity", root, error);
      }
      if (checkpointGeneration !== nativeGeneration)
        issue(
          "native-outcome-not-checkpointed",
          root,
          new Error("native work lacks a durable outcome checkpoint before interpretation"),
        );
      if (nativeWork !== 0)
        issue(
          "native-not-quiescent",
          root,
          new Error(
            `${nativeWork} native work token(s) still active; actual root preserved without live scan`,
          ),
        );
      else if (trustworthyRoot)
        for (const [name, cacheRoot] of [
          ["VIZE_CANON_CACHE_ROOT", env.VIZE_CANON_CACHE_ROOT],
          ["XDG_CACHE_HOME", env.XDG_CACHE_HOME],
          ["TMPDIR", env.TMPDIR],
        ] as const) {
          const walk = (directory: string): void => {
            let entries: string[], identity: fs.Stats;
            try {
              identity = fs.lstatSync(directory);
              assert(identity.isDirectory() && !identity.isSymbolicLink());
              entries = fs.readdirSync(directory).sort();
            } catch (error) {
              issue("read-directory", directory, error);
              files.push({
                root: name,
                path: path.relative(cacheRoot, directory) || ".",
                kind: "directory",
                state: "capture-failed",
                error: detail(error),
              });
              return;
            }
            for (const entry of entries) {
              const source = path.join(directory, entry),
                local = path.relative(cacheRoot, source);
              let info: fs.Stats;
              try {
                safeRelative(local);
                info = fs.lstatSync(source);
              } catch (error) {
                issue("lstat", source, error);
                files.push({
                  root: name,
                  path: local,
                  kind: "unknown",
                  state: "capture-failed",
                  error: detail(error),
                });
                continue;
              }
              if (info.isDirectory()) {
                files.push({
                  root: name,
                  path: local,
                  kind: "directory",
                  state: "directory-visited",
                });
                walk(source);
                continue;
              }
              if (info.isSymbolicLink()) {
                try {
                  const link = captureLinkLiteral(source, info);
                  files.push({
                    root: name,
                    path: local,
                    kind: "symlink",
                    state: "symlink-recorded",
                    target: Buffer.from(link.targetBase64, "base64").toString("utf8"), // Display only; raw bytes are authoritative.
                    link,
                  });
                } catch (error) {
                  issue("readlink", source, error);
                  files.push({
                    root: name,
                    path: local,
                    kind: "symlink",
                    state: "capture-failed",
                    error: detail(error),
                  });
                }
                if (entry.endsWith(".tsbuildinfo")) {
                  nativeNamedSymlinks.push(`${name}/${local}`);
                  issue(
                    "native-symlink-witness",
                    source,
                    new Error(
                      "native witness cannot be supplied through a symlink; literal link retained with zero witness credit",
                    ),
                  );
                }
                continue;
              }
              let bytes: Buffer | undefined;
              const row: CacheMember = {
                root: name,
                path: local,
                kind: info.isFile() ? "file" : "unknown",
                state: "capture-failed",
              };
              try {
                assert(info.isFile(), "unsupported non-regular cache member");
                bytes = readStable(source, options.controls);
                const target = path.join(captureDirectory, "actual-files", name, local);
                options.controls?.beforeCopy?.(source, target);
                writeVerified(owner, target, bytes);
                options.controls?.afterCopy?.(source, target);
                assert.equal(
                  digest(readStable(target)),
                  digest(bytes),
                  "cache copy must verify after control hook",
                );
                row.state = "copied-verified";
                row.copy = target;
                row.bytes = bytes.length;
                row.sha256 = digest(bytes);
              } catch (error) {
                issue("capture-member", source, error);
                row.error = detail(error);
                if (bytes)
                  try {
                    const target = path.join(
                      owner,
                      "quarantine",
                      `${String(currentPass).padStart(3, "0")}-${String(files.length).padStart(5, "0")}-${digest(bytes)}.bin`,
                    );
                    writeVerified(owner, target, bytes);
                    row.quarantine = target;
                    row.bytes = bytes.length;
                    row.sha256 = digest(bytes);
                  } catch (secondary) {
                    issue("quarantine-member", source, secondary);
                  }
              }
              // Interpret only after custody, and never let one invalid receipt stop later files.
              if (bytes && (row.copy || row.quarantine) && entry.endsWith(".tsbuildinfo")) {
                let key: string | null = null;
                if (entry.endsWith(".receipt.tsbuildinfo"))
                  try {
                    const value: unknown = JSON.parse(
                      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
                    );
                    assert(
                      value !== null &&
                        typeof value === "object" &&
                        !Array.isArray(value) &&
                        "key" in value &&
                        typeof value.key === "string" &&
                        value.key.length > 0,
                    );
                    key = value.key;
                  } catch (error) {
                    issue("parse-native-receipt", source, error);
                    row.receiptError = detail(error);
                  }
                nativeFiles.push({
                  root: name,
                  path: local,
                  bytes: bytes.length,
                  sha256: digest(bytes),
                  key,
                });
              }
              files.push(row);
            }
            try {
              sameIdentity(identity, fs.lstatSync(directory));
            } catch (error) {
              issue("directory-identity", directory, error);
            }
          };
          walk(cacheRoot);
        }
      const report: CaptureReport = {
        root,
        cacheRootIdentity,
        owner,
        pass: currentPass,
        inventoryPath: null,
        files,
        nativeFiles,
        nativeNamedSymlinks,
        captureErrors: [...captureErrors],
        complete: false,
      };
      const makeInventory = () => ({
        ...locatorObject(),
        ...report,
        captureErrors: [...captureErrors],
        complete: nativeWork === 0 && captureErrors.length === 0,
      });
      report.inventoryPath = persist(
        path.join(captureDirectory, "inventory.json"),
        "inventory",
        makeInventory,
      );
      report.captureErrors = [...captureErrors];
      report.complete =
        nativeWork === 0 && captureErrors.length === 0 && report.inventoryPath !== null;
      latest = report;
      return report;
    },
  };
  function locatorObject(): Record<string, unknown> {
    return {
      policy: TRANSACTIONAL_CACHE_POLICY,
      root,
      cacheRootIdentity,
      owner,
      cwdPhysical,
      roots: env,
      phase,
      nativeWork,
      homePreserved: process.env.HOME === home,
      checkpoints,
      originalRunError: runFailed ? detail(originalRunError) : null,
      captureErrors,
      cleanupErrors,
      forcedFailures,
      receiptPaths,
    };
  }
  let result: { ok: true; value: T } | { ok: false; error: unknown };
  active.set(root, cache);
  try {
    for (const directory of new Set(Object.values(env))) {
      fs.mkdirSync(directory);
      assert.deepEqual(fs.readdirSync(directory), []);
    }
    const before = Object.fromEntries(
      Object.entries(env).map(([name, directory]) => [name, fs.readdirSync(directory)]),
    );
    assert(Object.values(before).every((entries) => entries.length === 0));
    const started = persist(path.join(owner, "started.json"), "started", () => ({
      ...locatorObject(),
      before,
      emptyBefore: true,
      startedAt: new Date().toISOString(),
    }));
    if (started === null || captureErrors.length)
      throw new Error("cache started custody was not fully successful; callback not launched");
    options.onRegister?.(cache);
    assert.equal(process.env.HOME, home);
    result = { ok: true, value: await run(cache) };
  } catch (error) {
    runFailed = true;
    originalRunError = error;
    result = { ok: false, error };
  }
  // Fresh final pass detects callback writes after an earlier explicit capture.
  try {
    await cache.capture();
  } catch (error) {
    issue("final-capture", root, error);
  }
  if (process.env.HOME !== home)
    issue(
      "home-changed",
      null,
      new Error("HOME changed during cache lifetime; owner did not mutate HOME"),
    );
  const baseReport = (): TerminalReport => ({
    ...(latest ?? {
      root,
      cacheRootIdentity,
      owner,
      pass: pass - 1,
      inventoryPath: null,
      files: [],
      nativeFiles: [],
      nativeNamedSymlinks: [],
      complete: false,
    }),
    captureErrors: [...captureErrors],
    complete: latest?.complete === true && captureErrors.length === 0,
    policy: TRANSACTIONAL_CACHE_POLICY,
    cwdPhysical,
    roots: env,
    checkpoints,
    originalRunError: runFailed ? detail(originalRunError) : null,
    forcedFailures,
    cleanupErrors: [...cleanupErrors],
    removed: !fs.existsSync(root),
    preserved: fs.existsSync(root),
    homePreserved: process.env.HOME === home,
    receiptPaths: [...receiptPaths],
    pendingOracle: phase === "pending-oracle",
    nativeWork,
    phase,
  });
  // A verified complete intent receipt must precede any destructive operation.
  const beforeCleanup = persist(path.join(owner, "after.json"), "after", baseReport);
  const mayDelete =
    result.ok &&
    captureErrors.length === 0 &&
    forcedFailures.length === 0 &&
    nativeWork === 0 &&
    baseReport().complete &&
    beforeCleanup !== null;
  if (mayDelete && options.preserveSuccess && result.ok) {
    phase = "pending-oracle";
    const pendingSignature = signature(baseReport().files);
    persist(path.join(owner, "pending-oracle.json"), "pending-oracle", baseReport);
    if (captureErrors.length === 0) {
      pending.set(root, {
        async verify() {
          assert.equal(phase, "pending-oracle");
          await cache.capture();
          if (signature(baseReport().files) !== pendingSignature)
            issue(
              "pending-owner-changed",
              root,
              new Error("cache members changed after semantic capture; actual owner retained"),
            );
          persist(path.join(owner, "oracle-custody.json"), "oracle-custody", () => ({
            ...baseReport(),
            externalOracleDeclaredQualified: true,
          }));
          if (captureErrors.length || forcedFailures.length || !baseReport().complete)
            throw new TransactionalCacheError(baseReport(), undefined, [
              ...errorObjects,
              ...forcedReasons,
            ]);
        },
        async finish(allowCleanup: boolean, reason?: unknown) {
          if (!allowCleanup)
            cache.markFailed(reason ?? new Error("external oracle did not verify this cohort"));
          persist(
            path.join(owner, "oracle-release-intent.json"),
            "oracle-release-intent",
            baseReport,
          );
          if (
            allowCleanup &&
            captureErrors.length === 0 &&
            forcedFailures.length === 0 &&
            baseReport().complete
          )
            try {
              options.controls?.beforeCleanup?.(root);
              fs.rmSync(root, { recursive: true, force: true });
            } catch (error) {
              issue("cleanup", root, error, true);
            }
          persist(path.join(owner, "oracle-terminal.json"), "oracle-terminal", baseReport);
          phase = "closed";
          active.delete(root);
          pending.delete(root);
          if (captureErrors.length || cleanupErrors.length || forcedFailures.length)
            throw new TransactionalCacheError(baseReport(), undefined, [
              ...errorObjects,
              ...forcedReasons,
            ]);
        },
      });
      return result.value;
    }
  }
  if (mayDelete && captureErrors.length === 0 && forcedFailures.length === 0)
    try {
      options.controls?.beforeCleanup?.(root);
      fs.rmSync(root, { recursive: true, force: true });
    } catch (error) {
      issue("cleanup", root, error, true);
    }
  persist(path.join(owner, "terminal.json"), "terminal", baseReport);
  phase = "closed";
  active.delete(root);
  const terminal = baseReport();
  if (
    !result.ok ||
    captureErrors.length ||
    cleanupErrors.length ||
    forcedFailures.length ||
    nativeWork !== 0
  ) {
    throw new TransactionalCacheError(terminal, runFailed ? originalRunError : undefined, [
      ...(!result.ok ? [result.error] : []),
      ...errorObjects,
      ...forcedReasons,
    ]);
  }
  return result.value;
}
function signature(files: CacheMember[]): string {
  return JSON.stringify(
    files.map((row) => ({
      root: row.root,
      path: row.path,
      kind: row.kind,
      state: row.state,
      bytes: row.bytes ?? null,
      sha256: row.sha256 ?? null,
      link: row.link ?? null,
      error: row.error ?? null,
      receiptError: row.receiptError ?? null,
    })),
  );
}
