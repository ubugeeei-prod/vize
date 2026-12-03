/** Deterministic non-product controls for prospective cache custody. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  activeTransactionalOwners,
  preserveActiveTransactionalOwners,
  releaseVerifiedTransactionalOwners,
  TransactionalCacheError,
  withTransactionalCache,
  type CacheControlHooks,
  type CaptureReport,
  type TransactionalCache,
} from "./transactional-cache.ts";

const out = path.resolve(process.argv[2] ?? "evidence/transactional-cache-controls");
assert(!fs.existsSync(out), "new source-only control evidence owner");
fs.mkdirSync(out, { recursive: true });
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "vize-transactional-cache-control-"));
const project = path.join(fixture, "project");
fs.mkdirSync(project);
const home = process.env.HOME,
  priorEnvironment = { ...process.env };
const retained = new Set<string>();
const results: { name: string; nativeVizeCalls: 0; detail: unknown }[] = [];
function write(file: string, bytes: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
function seed(cache: TransactionalCache, first = "a-first.bin"): void {
  write(path.join(cache.env.VIZE_CANON_CACHE_ROOT, first), "first-actual-bytes");
  write(path.join(cache.env.VIZE_CANON_CACHE_ROOT, "z-later.bin"), "later-same-root");
  write(path.join(cache.env.XDG_CACHE_HOME, "later/nested.bin"), "later-xdg-root");
  write(path.join(cache.env.TMPDIR, "later.tmp"), "later-temporary-root");
}
function assertLater(report: CaptureReport): void {
  for (const [root, file, expected] of [
    ["VIZE_CANON_CACHE_ROOT", "z-later.bin", "later-same-root"],
    ["XDG_CACHE_HOME", "later/nested.bin", "later-xdg-root"],
    ["TMPDIR", "later.tmp", "later-temporary-root"],
  ]) {
    const row = report.files.find((member) => member.root === root && member.path === file);
    assert(row);
    assert.equal(row.state, "copied-verified");
    assert(row.copy);
    assert.equal(fs.readFileSync(row.copy, "utf8"), expected);
  }
}
async function failed(
  name: string,
  controls: CacheControlHooks,
  run: (cache: TransactionalCache) => Promise<void>,
): Promise<TransactionalCacheError> {
  let error: unknown;
  try {
    await withTransactionalCache({ cwd: project, owner: path.join(out, name), controls }, run);
  } catch (caught: unknown) {
    error = caught;
  }
  assert(error instanceof TransactionalCacheError, name);
  assert(error.report.preserved, name);
  assert(fs.existsSync(error.report.root));
  retained.add(error.report.root);
  return error;
}
function record(name: string, detail: unknown): void {
  results.push({ name, nativeVizeCalls: 0, detail });
}
try {
  let healthyRoot = "";
  await withTransactionalCache(
    { cwd: project, owner: path.join(out, "healthy") },
    async (cache) => {
      healthyRoot = cache.root;
      assert.equal(cache.phase, "open");
      assert(activeTransactionalOwners().includes(cache));
      assert(
        fs.existsSync(path.join(cache.owner, "started.json")),
        "started receipt precedes callback",
      );
      const started: unknown = JSON.parse(
        fs.readFileSync(path.join(cache.owner, "started.json"), "utf8"),
      );
      assert(started !== null && typeof started === "object" && "cacheRootIdentity" in started);
      const actualIdentity = fs.lstatSync(cache.root);
      assert.deepEqual(started.cacheRootIdentity, {
        dev: actualIdentity.dev,
        ino: actualIdentity.ino,
        mode: actualIdentity.mode,
      });
      assert.deepEqual(
        Object.values(cache.env).map((root) => fs.readdirSync(root)),
        [[], [], [], [], []],
      );
      seed(cache);
      write(
        path.join(cache.env.VIZE_CANON_CACHE_ROOT, "native.receipt.tsbuildinfo"),
        '{"key":"native-key"}',
      );
      write(
        path.join(cache.env.VIZE_CANON_CACHE_ROOT, "native.tsbuildinfo"),
        Buffer.from([0xff, 0, 1, 2]),
      );
      const settled = cache.beginNativeWork();
      settled();
      assert.throws(settled, /settles once/u);
      cache.checkpoint({
        status: 1,
        signal: null,
        error: null,
        purpose: "non-product source-only metadata control",
      });
      const capture = await cache.capture();
      assert(capture.complete);
      assert.equal(capture.captureErrors.length, 0);
      assertLater(capture);
      assert(capture.nativeFiles.some((file) => file.key === "native-key"));
      assert(capture.nativeFiles.some((file) => file.key === null));
      assert.throws(() => cache.beginNativeWork(), /forbidden after sealed/u);
      assert.equal(process.env.HOME, home);
    },
  );
  assert(!fs.existsSync(healthyRoot));
  record("healthy-verified-cleanup", {
    removed: true,
    sealedNativeRefusal: true,
    allRootsRetainedBeforeCleanup: true,
  });

  // A real Node actor, never Vize, produces malformed cache metadata and original exit7.
  const nativeFailure = new Error("original Node actor exit7; preserve this exact cause");
  const malformed = await failed("malformed-real-node-exit7", {}, async (cache) => {
    const stdout = path.join(cache.owner, "node-actor.stdout.bin"),
      stderr = path.join(cache.owner, "node-actor.stderr.bin");
    const stdoutFd = fs.openSync(stdout, "wx"),
      stderrFd = fs.openSync(stderr, "wx");
    const settle = cache.beginNativeWork();
    const script = `const fs=require('node:fs'),p=require('node:path');const w=(r,n,b)=>{fs.mkdirSync(p.dirname(p.join(r,n)),{recursive:true});fs.writeFileSync(p.join(r,n),b)};w(process.env.VIZE_CANON_CACHE_ROOT,'a.receipt.tsbuildinfo','{"key":');w(process.env.VIZE_CANON_CACHE_ROOT,'z-later.bin','later-same-root');w(process.env.XDG_CACHE_HOME,'later/nested.bin','later-xdg-root');w(process.env.TMPDIR,'later.tmp','later-temporary-root');process.stdout.write(Buffer.from([0x66,0xff,0x00]));process.stderr.write('original-node-stderr');process.exitCode=7;`;
    let status: number | null = null,
      signal: NodeJS.Signals | null = null,
      spawnError: string | null = null;
    try {
      const child = spawn(process.execPath, ["-e", script], {
        env: { ...process.env, ...cache.env },
        stdio: ["ignore", stdoutFd, stderrFd],
      });
      await new Promise<void>((resolve) => {
        child.once("error", (error) => {
          spawnError = error.message;
        });
        child.once("close", (code, closedSignal) => {
          status = code;
          signal = closedSignal;
          resolve();
        });
      });
    } finally {
      fs.closeSync(stdoutFd);
      fs.closeSync(stderrFd);
      settle();
    }
    cache.checkpoint({
      status,
      signal,
      error: spawnError,
      executable: process.execPath,
      product: false,
    });
    assert.equal(status, 7);
    assert.equal(signal, null);
    assert.equal(spawnError, null);
    assert.deepEqual(fs.readFileSync(stdout), Buffer.from([0x66, 0xff, 0x00]));
    assert.equal(fs.readFileSync(stderr, "utf8"), "original-node-stderr");
    const capture = await cache.capture();
    assertLater(capture);
    assert(capture.captureErrors.some((issue) => issue.stage === "parse-native-receipt"));
    throw nativeFailure;
  });
  assert.equal(malformed.originalRunError, nativeFailure);
  assert.equal(malformed.cause, nativeFailure);
  assert(malformed.errors.includes(nativeFailure));
  assert.equal(malformed.report.originalRunError?.message, nativeFailure.message);
  assertLater(malformed.report);
  const malformedRow = malformed.report.files.find((row) => row.path === "a.receipt.tsbuildinfo");
  assert(malformedRow?.copy);
  assert.equal(fs.readFileSync(malformedRow.copy, "utf8"), '{"key":');
  const firstCheckpoint: unknown = malformed.report.checkpoints[0];
  assert(
    firstCheckpoint !== null && typeof firstCheckpoint === "object" && "status" in firstCheckpoint,
  );
  assert.equal(firstCheckpoint.status, 7);
  record("malformed-receipt-later-roots-and-original-status", {
    originalExit: 7,
    rawInvalidUtf8Preserved: true,
    originalCauseIdentity: true,
    captureErrors: malformed.report.captureErrors,
  });

  for (const mode of ["read", "copy", "corrupt-readback"] as const) {
    const controls: CacheControlHooks =
      mode === "read"
        ? {
            beforeRead(source) {
              if (source.endsWith("a-first.bin"))
                throw new Error("deterministic unreadable-member control");
            },
          }
        : mode === "copy"
          ? {
              beforeCopy(source) {
                if (source.endsWith("a-first.bin"))
                  throw new Error("deterministic copy-failure control");
              },
            }
          : {
              afterCopy(source, destination) {
                if (source.endsWith("a-first.bin"))
                  fs.writeFileSync(destination, "corrupted-custody-copy");
              },
            };
    const error = await failed(mode, controls, async (cache) => {
      seed(cache);
      cache.checkpoint({ status: 0, signal: null, error: null });
    });
    assertLater(error.report);
    assert.equal(error.report.originalRunError, null);
    assert.equal(error.originalRunError, undefined);
    assert.equal(
      fs.readFileSync(path.join(error.report.root, "canon/a-first.bin"), "utf8"),
      "first-actual-bytes",
    );
    const row = error.report.files.find((member) => member.path === "a-first.bin");
    assert(row);
    if (mode !== "read") {
      assert(row.quarantine);
      assert.equal(fs.readFileSync(row.quarantine, "utf8"), "first-actual-bytes");
    }
    record(`${mode}-continues-later-roots`, {
      rootPreserved: true,
      originalRunError: null,
      quarantine: row.quarantine ?? null,
    });
  }

  const changedIdentity = await failed(
    "changed-read-identity",
    {
      afterRead(source) {
        if (source.endsWith("a-first.bin"))
          fs.utimesSync(source, new Date(1700000000000), new Date(1700000000000));
      },
    },
    async (cache) => {
      seed(cache);
      cache.checkpoint({ status: 0, signal: null, error: null });
    },
  );
  assertLater(changedIdentity.report);
  assert(
    changedIdentity.report.captureErrors.some((issue) =>
      /cache identity/u.test(issue.error.message),
    ),
  );
  record("unstable-read-refused", { rootPreserved: true, laterRootsAttempted: true });

  for (const kind of ["inventory", "after", "native-outcome"] as const) {
    const error = await failed(
      `receipt-${kind}`,
      {
        beforeReceipt(_destination, actual) {
          if (actual === kind) throw new Error(`deterministic ${kind} receipt-write failure`);
        },
      },
      async (cache) => {
        seed(cache);
        cache.checkpoint({ status: 0, signal: null, error: null });
      },
    );
    assertLater(error.report);
    assert(error.report.captureErrors.some((issue) => issue.stage === `receipt:${kind}`));
    const fallback = error.report.receiptPaths.find((file) =>
      path.basename(file).startsWith("cache-recovery-"),
    );
    assert(fallback);
    const recovered: unknown = JSON.parse(fs.readFileSync(fallback, "utf8"));
    assert(recovered !== null && typeof recovered === "object" && "root" in recovered);
    assert.equal(recovered.root, error.report.root);
    assert.equal(error.report.originalRunError, null);
    record(`normal-${kind}-receipt-failure-keeps-root`, { fallback, laterRootsAttempted: true });
  }

  const symlink = await failed("symlink-not-followed", {}, async (cache) => {
    seed(cache);
    const outside = path.join(fixture, "outside-secret");
    write(outside, "must-not-be-copied");
    fs.symlinkSync(outside, path.join(cache.env.VIZE_CANON_CACHE_ROOT, "a.receipt.tsbuildinfo"));
    cache.checkpoint({ status: 0, signal: null, error: null });
  });
  assertLater(symlink.report);
  assert(
    symlink.report.nativeNamedSymlinks.includes("VIZE_CANON_CACHE_ROOT/a.receipt.tsbuildinfo"),
  );
  const nativeLink = symlink.report.files.find((row) => row.path === "a.receipt.tsbuildinfo");
  assert(nativeLink?.link);
  assert.equal(nativeLink.link.nativeWitnessCredit, 0);
  assert.equal(
    Buffer.from(nativeLink.link.targetBase64, "base64").toString("utf8"),
    nativeLink.target,
  );
  assert(
    !symlink.report.files.some(
      (row) => row.copy && fs.readFileSync(row.copy, "utf8") === "must-not-be-copied",
    ),
  );
  record("symlink-recorded-never-followed", {
    nativeWitnessRefused: true,
    laterRootsRetained: true,
  });

  const cleanup = await failed(
    "cleanup-fault",
    {
      beforeCleanup() {
        throw new Error("deterministic cleanup-failure control");
      },
    },
    async (cache) => {
      seed(cache);
      cache.checkpoint({ status: 0, signal: null, error: null });
    },
  );
  assertLater(cleanup.report);
  assert.equal(cleanup.report.captureErrors.length, 0);
  assert.equal(cleanup.report.cleanupErrors.length, 1);
  assert.equal(cleanup.report.originalRunError, null);
  record("cleanup-error-distinct", {
    rootPreserved: true,
    captureErrors: 0,
    cleanupErrors: 1,
    originalRunError: null,
  });

  let callbackLaunched = false;
  const started = await failed(
    "started-receipt-fault",
    {
      beforeReceipt(_file, kind) {
        if (kind === "started") throw new Error("deterministic started receipt failure");
      },
    },
    async () => {
      callbackLaunched = true;
    },
  );
  assert.equal(callbackLaunched, false);
  record("started-failure-never-launches-callback", { rootPreserved: started.report.preserved });

  let liveCapture: CaptureReport | null = null;
  const live = await failed("live-native-capture-refusal", {}, async (cache) => {
    seed(cache);
    const settle = cache.beginNativeWork();
    liveCapture = await cache.capture();
    settle();
    cache.checkpoint({ status: 0, signal: null, error: null });
  });
  assert(liveCapture);
  assert(live.report.captureErrors.some((issue) => issue.stage === "native-not-quiescent"));
  assertLater(live.report);
  record("live-capture-refused-final-joined-pass-retains-all", { rootPreserved: true });

  const noCheckpoint = await failed("missing-native-outcome-checkpoint", {}, async (cache) => {
    seed(cache);
    const settle = cache.beginNativeWork();
    settle();
  });
  assertLater(noCheckpoint.report);
  assert(
    noCheckpoint.report.captureErrors.some(
      (issue) => issue.stage === "native-outcome-not-checkpointed",
    ),
  );
  record("missing-outcome-refused", { rootPreserved: true, noInterpretationCredit: true });

  let pendingRoot = "";
  const pendingValue = await withTransactionalCache(
    { cwd: project, owner: path.join(out, "pending-success"), preserveSuccess: true },
    async (cache) => {
      pendingRoot = cache.root;
      seed(cache);
      cache.checkpoint({ status: 1, signal: null, error: null });
      return "external-oracle-value";
    },
  );
  assert.equal(pendingValue, "external-oracle-value");
  assert(fs.existsSync(pendingRoot));
  assert.equal(
    activeTransactionalOwners().find((cache) => cache.root === pendingRoot)?.phase,
    "pending-oracle",
  );
  await releaseVerifiedTransactionalOwners([pendingRoot]);
  assert(!fs.existsSync(pendingRoot));
  record("pending-external-oracle-success-release", {
    keptBeforeVerdict: true,
    removedAfterVerifiedRelease: true,
  });

  const changedRoots: string[] = [];
  for (const name of ["pending-changed", "pending-peer"])
    await withTransactionalCache(
      { cwd: project, owner: path.join(out, name), preserveSuccess: true },
      async (cache) => {
        changedRoots.push(cache.root);
        seed(cache);
        cache.checkpoint({ status: 1, signal: null, error: null });
      },
    );
  assert(changedRoots[0]);
  write(path.join(changedRoots[0], "canon/a-first.bin"), "changed-after-external-callback");
  await assert.rejects(
    () => releaseVerifiedTransactionalOwners(changedRoots),
    /pending oracle cache release failed/u,
  );
  for (const root of changedRoots) {
    assert(fs.existsSync(root));
    retained.add(root);
  }
  record("changed-pending-owner-keeps-entire-cohort", { roots: changedRoots, peerPreserved: true });
  await assert.rejects(
    () => releaseVerifiedTransactionalOwners(["/not-a-pending-owner"]),
    /unknown pending/u,
  );
  record("unknown-pending-root-refused", { refused: true });

  let forcedRoot = "";
  await assert.rejects(
    () =>
      withTransactionalCache(
        { cwd: project, owner: path.join(out, "registered-forced-preserve") },
        async (cache) => {
          forcedRoot = cache.root;
          seed(cache);
          cache.checkpoint({ status: 7, signal: null, error: null });
          const reports = await preserveActiveTransactionalOwners(
            new Error("control termination after all Node actors joined"),
          );
          assert(reports.some((report) => report.root === cache.root));
          assert(fs.existsSync(cache.root));
        },
      ),
    TransactionalCacheError,
  );
  assert(fs.existsSync(forcedRoot));
  retained.add(forcedRoot);
  assert.equal(activeTransactionalOwners().length, 0);
  record("registered-joined-termination-retains-owner", { root: forcedRoot });

  assert.deepEqual({ ...process.env }, priorEnvironment);
  assert.equal(process.env.HOME, home);
  const roots: { root: string; exists: boolean }[] = [];
  for (const root of retained) {
    assert(fs.existsSync(root));
    roots.push({ root, exists: true });
  }
  fs.writeFileSync(
    path.join(out, "complete.json"),
    `${JSON.stringify(
      {
        schema: "vize.project-discovery.transactional-cache-controls",
        version: 1,
        cases: results.length,
        results,
        retainedActualOwners: roots,
        productInvocations: 0,
        rustBuilds: 0,
        nativeNodeActors: 1,
        allEnvironmentUnchanged: true,
        homePreserved: true,
        sourceOnly: true,
        nativeTimingQualification: false,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      cases: results.length,
      retainedActualOwners: roots.length,
      productInvocations: 0,
      rustBuilds: 0,
      nativeNodeActors: 1,
    }),
  );
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}
