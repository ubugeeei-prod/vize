import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assertNoSurvivors,
  assertDistinctExecutables,
  assertCleanRepository,
  revision,
  writeJson as json,
  auditRssFile,
  auditTimeoutMs,
  readProc,
  samplerDeadlineMs,
  samplerRelativePath,
  samplerRevision,
  samplerSha256,
  sha256,
  startSampler,
  stopSampler,
  type FailureSink,
  type Sampler,
  type RssObservation,
  type ProcessAnchor,
} from "./real-project-observation-rss.ts";

import {
  observeRequests,
  snapshot,
  type Snapshot,
  type RequestObservation,
} from "./real-project-observation-requests.ts";

type SessionModule = typeof import("../../tooling/support/lsp/session.ts");
type AuditModule = typeof import("../../tooling/support/real-project-lsp-audit.ts");
type Session = InstanceType<SessionModule["LspSession"]>;
type AuditResult = Awaited<ReturnType<AuditModule["runRealProjectLspAudit"]>>;
interface ObservationError {
  stage: string;
  snapshot: Snapshot | null;
}
interface Cpu {
  user: number;
  system: number;
}
interface SessionOwner {
  session: Session;
  sampler: Sampler | null;
  directory: string;
  anchor: ProcessAnchor | null;
}
interface SourceFile {
  path: string;
  sha256: string;
}
interface Prepared {
  repository: string;
  output: string;
  driverRepository: string;
  samplerPath: string;
  root: { path: string; sha256: string };
  native: { path: string; sha256: string };
  sessionPath: string;
  auditPath: string;
  sources: SourceFile[];
  sourceRevision: string;
  driverRevision: string;
  node: { version: string; v8: string; executable: string };
}

function required(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name];
  assert.ok(value, "required observation setting: " + name);
  return value;
}
async function prepare(environment: NodeJS.ProcessEnv): Promise<Prepared> {
  assert.equal(process.platform, "linux");
  assert.equal(environment.VIZE_LSP_REQUIRE_SOURCE_BUILD, "1");
  assert.equal(environment.REAL_PROJECT_LSP_TIMEOUT_MS, String(auditTimeoutMs));
  const repository = fs.realpathSync(required(environment, "VIZE_MEASUREMENT_REPOSITORY"));
  assert.equal(fs.realpathSync(process.cwd()), repository);
  assertCleanRepository(repository);
  const sourceRevision = revision(repository);
  assert.equal(sourceRevision, required(environment, "VIZE_MEASUREMENT_SOURCE_REVISION"));
  assert.match(sourceRevision, /^[0-9a-f]{40}$/u);
  const driverRepository = fs.realpathSync(
    required(environment, "VIZE_MEASUREMENT_DRIVER_REPOSITORY"),
  );
  assert.notEqual(repository, driverRepository, "sampler repository must be explicit and separate");
  const driverRevision = revision(driverRepository);
  assert.equal(driverRevision, samplerRevision);
  const samplerPath = path.join(driverRepository, samplerRelativePath);
  assert.equal(sha256(samplerPath), samplerSha256);
  const sampler: unknown = await import(pathToFileURL(samplerPath).href);
  assert.ok(sampler !== null && typeof sampler === "object" && "parseDeadlineMs" in sampler);
  assert.ok(typeof sampler.parseDeadlineMs === "function");
  const parseDeadline = sampler.parseDeadlineMs as (text?: string) => unknown;
  assert.equal(parseDeadline(), 330_000, "existing default watchdog remains unchanged");
  assert.equal(parseDeadline(String(samplerDeadlineMs)), 624_000, "precheck explicit finite bound");
  const output = path.resolve(required(environment, "VIZE_REAL_PROJECT_OBSERVATION"));
  assert.ok(!fs.existsSync(output), "fresh output directory required");
  fs.mkdirSync(output, { recursive: true });
  const sessionPath = path.join(repository, "tests/tooling/support/lsp/session.ts");
  const auditPath = path.join(repository, "tests/tooling/support/real-project-lsp-audit.ts");
  const common = [
    [fileURLToPath(import.meta.url), "VIZE_MEASUREMENT_OBSERVER_SHA256"],
    [
      fileURLToPath(new URL("./real-project-observation-rss.ts", import.meta.url)),
      "VIZE_MEASUREMENT_RSS_HELPER_SHA256",
    ],
    [
      fileURLToPath(new URL("./real-project-observation-requests.ts", import.meta.url)),
      "VIZE_MEASUREMENT_REQUEST_HELPER_SHA256",
    ],
  ] as const;
  for (const [file, setting] of common) assert.equal(sha256(file), required(environment, setting));
  const sources = [
    sessionPath,
    auditPath,
    samplerPath,
    path.join(repository, "tests/_fixtures/vue-ecosystem-fixtures.json"),
    ...common.map(([file]) => file),
  ].map((file) => ({ path: file, sha256: sha256(file) }));
  const rootPath = fs.realpathSync(required(environment, "VIZE_LSP_BIN"));
  const nativePath = fs.realpathSync(required(environment, "VIZE_REAL_PROJECT_NATIVE_BINARY"));
  const nativeHash = required(environment, "VIZE_REAL_PROJECT_NATIVE_SHA256");
  assert.match(nativeHash, /^[0-9a-f]{64}$/u);
  assert.equal(sha256(nativePath), nativeHash, "native image must match controller/provider pin");
  const rootImage = { path: rootPath, sha256: sha256(rootPath) };
  const nativeImage = { path: nativePath, sha256: nativeHash };
  assertDistinctExecutables(rootImage, nativeImage);
  return {
    repository,
    output,
    driverRepository,
    samplerPath,
    sessionPath,
    auditPath,
    sources,
    sourceRevision,
    driverRevision,
    node: { version: process.version, v8: process.versions.v8, executable: process.execPath },
    root: rootImage,
    native: nativeImage,
  };
}

export function preserveSession<T>(
  create: () => T,
  setup: (session: T) => void,
  failure: FailureSink,
): T {
  const session = create();
  try {
    setup(session);
  } catch (error) {
    try {
      failure("session-observer-setup", error);
    } catch {
      /* Preserve cleanup authority. */
    }
  }
  return session;
}
export type OriginalOutcome<T> =
  | { passed: true; failed: false; value: T }
  | { passed: false; failed: true; error: unknown };
export async function settleOriginal<T>(run: () => Promise<T>): Promise<OriginalOutcome<T>> {
  try {
    return { passed: true, failed: false, value: await run() };
  } catch (error) {
    return { passed: false, failed: true, error };
  }
}

export interface ObservationOutcome {
  originalCompleted: boolean;
  originalPassed: boolean;
  originalFailed: boolean;
  originalResult: Snapshot | null;
  originalError: Snapshot | null;
  auditElapsedNs: string;
  attributionTainted: boolean;
  verdict: "observation_failed" | "original_failed" | "original_passed";
  errors: ObservationError[];
  scope: string;
  cpuScope: string;
  cachePolicy: string;
  observerSynchronousCpuUsage: Cpu;
  driverCpuUsageIncludingOriginalAudit: Cpu;
  resources: RssObservation[];
}

/** Run only when explicitly invoked; importing this module launches no workload. */
export async function runObservation(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<ObservationOutcome> {
  const errors: ObservationError[] = [];
  const requests: RequestObservation[] = [];
  const owners: SessionOwner[] = [];
  const observerCpu: Cpu = { user: 0, system: 0 };
  const driverCpu = process.cpuUsage();
  let auditCompleted = false;
  let originalCompleted = false;
  let originalFailed = false;
  let originalResult: AuditResult | undefined;
  let originalError: unknown;
  let originalResultSnapshot: Snapshot | null = null;
  let originalErrorSnapshot: Snapshot | null = null;
  let prepared: Prepared | undefined;
  let auditElapsedNs = "0";
  const fail: FailureSink = (stage, error) => {
    let captured: Snapshot | null = null;
    try {
      captured = snapshot(error);
    } catch {
      /* A missing capture is explicitly an observation failure. */
    }
    errors.push({ stage, snapshot: captured });
  };
  const observe = (stage: string, operation: () => void): void => {
    const before = process.cpuUsage();
    try {
      operation();
    } catch (error) {
      fail(stage, error);
    } finally {
      const cpu = process.cpuUsage(before);
      observerCpu.user += cpu.user;
      observerCpu.system += cpu.system;
    }
  };
  const resources: RssObservation[] = [];
  try {
    prepared = await prepare(environment);
    const selected = prepared;
    const sourceSession: SessionModule = await import(pathToFileURL(selected.sessionPath).href);
    const sourceAudit: AuditModule = await import(pathToFileURL(selected.auditPath).href);
    assert.equal(typeof sourceSession.LspSession, "function");
    assert.equal(typeof sourceAudit.runRealProjectLspAudit, "function");
    const registry = JSON.parse(
      fs.readFileSync(
        path.join(selected.repository, "tests/_fixtures/vue-ecosystem-fixtures.json"),
        "utf8",
      ),
    ) as {
      projects: Parameters<AuditModule["selectProjects"]>[0];
    };
    const selection = sourceAudit.selectProjects(registry.projects, environment);
    assert.deepEqual(
      selection.projects.map((project) => project.id),
      ["hoppscotch"],
      "scope must already select exactly the original Hoppscotch fixture",
    );
    observe("source-metadata", () => json(path.join(selected.output, "sources.json"), selected));
    const createSession = (): Session => {
      // Only the actual constructor may throw here. Every observer operation after spawn is isolated.
      let spawnNs = "unobserved";
      observe("session-spawn-clock", () => {
        spawnNs = process.hrtime.bigint().toString();
      });
      return preserveSession(
        () => new sourceSession.LspSession(),
        (session) => {
          const owner: SessionOwner = {
            session,
            sampler: null,
            anchor: null,
            directory: path.join(selected.output, "session-" + owners.length),
          };
          owners.push(owner);
          observe("session-observer-setup", () => {
            const anchor = {
              pid: session.processId,
              startTicks: readProc(session.processId).startTicks,
              spawnNs,
            };
            owner.anchor = anchor;
            fs.mkdirSync(owner.directory);
            observeRequests(session, requests, fail, observe);
            json(path.join(owner.directory, "process-start.json"), anchor);
            owner.sampler = startSampler({
              samplerPath: selected.samplerPath,
              anchor,
              output: owner.directory,
              auditCompleted: () => auditCompleted,
              failure: fail,
            });
          });
        },
        fail,
      );
    };
    const started = process.hrtime.bigint();
    // This try/catch encloses only the unchanged audit call. Undefined rejections still set failed.
    try {
      const original = await settleOriginal(() =>
        sourceAudit.runRealProjectLspAudit(environment, { createSession }),
      );
      originalCompleted = true;
      originalFailed = original.failed;
      if (original.passed) originalResult = original.value;
      else originalError = original.error;
    } finally {
      auditCompleted = true; // Original exerciseLspLifecycle has already run shutdown in its finally.
      auditElapsedNs = (process.hrtime.bigint() - started).toString();
    }
    observe("original-packet", () => {
      if (originalFailed) originalErrorSnapshot = snapshot(originalError);
      else originalResultSnapshot = snapshot(originalResult);
    });
    observe("scope", () => {
      assert.equal(owners.length, 1, "exactly one original source server required");
      if (!originalFailed) {
        assert.ok(
          originalResult !== undefined && !originalResult.skipped,
          "skipped audit is an observation/scope failure",
        );
        assert.deepEqual(
          originalResult.report.projects.map((project) => project.id),
          ["hoppscotch"],
        );
      }
    });
  } catch (error) {
    fail("observer-preflight-or-import", error);
  } finally {
    // No observer exception can bypass this loop. Never stop sampling before audit completion.
    if (originalCompleted) {
      const cleanupStartedAt = performance.now();
      for (const owner of owners) {
        if (owner.sampler === null) {
          fail("sampler-unavailable", undefined);
          observe("sampler-survivors", () =>
            assertNoSurvivors(owner.anchor === null ? [] : [owner.anchor]),
          );
          continue;
        }
        const sampler = owner.sampler;
        try {
          const completion = await stopSampler(sampler, fail, cleanupStartedAt);
          observe("sampler-completion", () => {
            json(path.join(owner.directory, "process.json"), {
              ...completion,
              exitedGracefully: owner.session.exitedGracefully,
              samplerFailures: sampler.failures,
              closedBeforeAudit: sampler.closedBeforeAudit,
            });
            assert.equal(completion.forcedStop, false);
            assert.equal(completion.cleanupFailed, false);
            assert.equal(completion.deathConfirmed, true);
            assert.equal(completion.status?.code, 0);
            assert.equal(completion.status?.signal, null);
            assert.deepEqual(sampler.failures, []);
            assert.equal(sampler.closedBeforeAudit, false);
            assert.equal(owner.session.exitedGracefully, true);
            const custody = prepared;
            assert.ok(custody !== undefined);
            const rss = auditRssFile(sampler, custody.root, custody.native);
            assertNoSurvivors([
              ...rss.identities,
              ...(sampler.samplerAnchor === null ? [] : [sampler.samplerAnchor]),
            ]);
            resources.push(rss);
          });
        } catch (error) {
          fail("sampler-finalization", error);
        } finally {
          observe("sampler-survivors", () =>
            assertNoSurvivors([
              ...(owner.anchor === null ? [] : [owner.anchor]),
              ...(sampler.samplerAnchor === null ? [] : [sampler.samplerAnchor]),
            ]),
          );
        }
      }
    }
  }
  if (!originalCompleted) fail("original-audit-not-run", undefined);
  // A watchdog footer/forced cleanup is rejected under sampler-completion even if close
  // delivery races with the original audit's rejection microtask.
  const attributionTainted =
    owners.some((owner) => owner.sampler?.closedBeforeAudit === true) ||
    errors.some((error) => error.stage.startsWith("sampler"));
  const outcome: ObservationOutcome = {
    originalCompleted,
    originalPassed: originalCompleted && !originalFailed,
    originalFailed,
    originalResult: originalResultSnapshot,
    originalError: originalErrorSnapshot,
    auditElapsedNs,
    attributionTainted,
    verdict:
      errors.length > 0
        ? "observation_failed"
        : originalFailed
          ? "original_failed"
          : "original_passed",
    errors,
    scope:
      "unchanged actual-source Hoppscotch audit and deadlines; passive request/RSS observations; no Misskey acceptance claim",
    cpuScope:
      "synchronous observer spans plus driver CPU including original audit client; sampler CPU ticks cut before stop; no isolated total CPU claim",
    cachePolicy:
      "cold process and project owner; unchanged same-path fixture; not disk-cold: executable/source hashes read files before launch",
    observerSynchronousCpuUsage: observerCpu,
    driverCpuUsageIncludingOriginalAudit: process.cpuUsage(driverCpu),
    resources,
  };
  if (prepared !== undefined) {
    const selected = prepared;
    observe("source-custody-after", () => {
      assert.equal(revision(selected.repository), selected.sourceRevision);
      assertCleanRepository(selected.repository);
      assert.equal(revision(selected.driverRepository), selected.driverRevision);
      for (const source of selected.sources) assert.equal(sha256(source.path), source.sha256);
      assert.equal(sha256(selected.root.path), selected.root.sha256);
      assert.equal(sha256(selected.native.path), selected.native.sha256);
    });
    outcome.verdict = errors.length > 0 ? "observation_failed" : outcome.verdict;
    observe("request-output", () => json(path.join(selected.output, "requests.json"), requests));
    outcome.verdict = errors.length > 0 ? "observation_failed" : outcome.verdict;
    observe("outcome-output", () => json(path.join(selected.output, "outcome.json"), outcome));
    outcome.verdict = errors.length > 0 ? "observation_failed" : outcome.verdict;
  }
  return outcome;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outcome = await runObservation();
  if (outcome.verdict !== "original_passed") process.exitCode = 1;
}
