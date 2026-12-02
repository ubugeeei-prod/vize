/** Process receipts and same-cache format authentication for the frozen schedule. */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ObservationCache } from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import {
  withRetainedObservationCache,
  registerPersistentCache,
  finishPersistentCache,
} from "./retained-cache-lifecycle.ts";
import { captureProcessWithFiles } from "./retained-process-capture.ts";
import { cacheWitness, stableReceipts, type CacheWitness } from "./cache-campaign-cache.ts";
import { packet, type Packet } from "./cache-campaign-packet.ts";
import { authenticateAdvisorySummary } from "./cache-campaign-advisory.ts";
import {
  retainWitnessManifest,
  type ManifestReference,
  type RetentionStore,
} from "./cache-campaign-retention.ts";
import {
  encoded,
  sha,
  type CampaignPlan,
  type CaseName,
  type Lane,
  type Mode,
  type Phase,
  type Role,
  type Side,
} from "./cache-campaign-schema.ts";

export interface Observation {
  kind: "primary" | "format-authentication";
  lane: Lane;
  mode: Mode | "probe";
  case: CaseName;
  side: Side;
  role: Role;
  phase: Phase;
  index: number;
  command: string[];
  supervisor: string[];
  environment: NodeJS.ProcessEnv;
  rawDir: string;
  stdoutFile: string;
  cwdPhysical: string;
  cacheRoot: string;
  before: CacheWitness;
  after: CacheWitness | null;
  cacheWitnessError: string | null;
  elapsedNs: number;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  stdoutSha256: string;
  stderrSha256: string;
  maxRssBytes?: number;
  authenticationFor?: string;
  authenticationRawDir?: string;
  packetSha256?: string;
  authenticatedPacketSha256?: string;
  defaultSummary?: string;
  beforeManifest: ManifestReference;
  afterManifest?: ManifestReference;
  nativeOutcomePath?: string;
  processCapturePath?: string;
  guardianResultPath?: string;
  guardianLauncherPath?: string;
}

export interface InvocationContext {
  plan: CampaignPlan;
  corpus: string;
  output: string;
  backend: string;
  executables: Record<Role, string>;
  raw: Observation[];
  baseline: Packet | undefined;
  retention: RetentionStore;
}
interface InvocationOptions {
  lane: Lane;
  mode: Mode | "probe";
  caseName: CaseName;
  side: Side;
  phase: Phase;
  index: number;
  root: string;
  memory: boolean;
}
export class AfterProcessSnapshotFailure extends Error {
  readonly cacheRoot: string;
  readonly rawDir: string;
  readonly nativeOutcomePath: string;
  constructor(message: string, cacheRoot: string, rawDir: string, nativeOutcomePath: string) {
    super(message);
    this.name = "AfterProcessSnapshotFailure";
    this.cacheRoot = cacheRoot;
    this.rawDir = rawDir;
    this.nativeOutcomePath = nativeOutcomePath;
  }
}

function save(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}
function persist(context: InvocationContext, row: Observation): void {
  save(join(row.rawDir, "invocation.json"), row);
  save(join(context.output, "raw.json"), context.raw);
}

export function campaignArguments(lane: Lane, corpus: string, backend: string): string[] {
  if (lane === "check-1-advisory")
    return [
      "check",
      ".",
      "--quiet",
      "--servers",
      "1",
      "--tsconfig",
      join(corpus, "tsconfig.json"),
      "--no-config",
      "--corsa-path",
      backend,
    ];
  const args = [
    "check",
    ".",
    "--quiet",
    "--format",
    "json",
    "--no-config",
    "--tsconfig",
    join(corpus, "tsconfig.json"),
    "--corsa-path",
    backend,
  ];
  if (lane === "check-1") args.push("--servers", "1");
  return args;
}
export function campaignEnvironment(lane: Lane): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NO_COLOR: "1",
    LC_ALL: "C",
    LANG: "C",
    GOMAXPROCS: lane === "check-1" ? "1" : "8",
  };
  for (const key of ["PATH", "HOME"])
    if (process.env[key] !== undefined) env[key] = process.env[key];
  assert.equal(env.HOME, process.env.HOME, "HOME must be preserved");
  if (lane !== "check-max") env.RAYON_NUM_THREADS = "1";
  if (lane === "check-1-advisory") env.VIZE_BENCH = "1";
  return env;
}

function contains(parent: string, child: string): boolean {
  const distance = relative(parent, child);
  return (
    distance === "" ||
    (!isAbsolute(distance) && distance !== ".." && !distance.startsWith(`..${sep}`))
  );
}
/** Resolve existing ancestors before creating any directory, including symlink aliases. */
function physicalTarget(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  assert.notEqual(parent, path, "cache has no existing physical ancestor");
  return join(physicalTarget(parent), relative(parent, path));
}
export function admitCampaignOutput(corpus: string, output: string): void {
  assert(
    !contains(realpathSync(corpus), physicalTarget(output)),
    "output must be physically outside the corpus",
  );
}
function admitRequestedRoot(context: InvocationContext, root: string): void {
  const owner = join(realpathSync(context.output), "cache");
  const physical = physicalTarget(root);
  assert(physical !== owner && contains(owner, physical), "cache must be campaign-owned");
  assert(
    !contains(realpathSync(context.corpus), physical),
    "cache must be physically outside the corpus",
  );
}
function ownedCache(context: InvocationContext, root: string): ObservationCache {
  admitRequestedRoot(context, root);
  mkdirSync(root, { recursive: true });
  const temporary = join(root, "tmp");
  const env = {
    VIZE_CANON_CACHE_ROOT: join(root, "canon"),
    XDG_CACHE_HOME: join(root, "xdg"),
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
  };
  for (const directory of new Set(Object.values(env))) {
    assert(
      contains(realpathSync(root), physicalTarget(directory)),
      "cache child escaped its owner",
    );
    mkdirSync(directory, { recursive: true });
  }
  return { root: realpathSync(root), cwdPhysical: realpathSync(context.corpus), env };
}

function capture(
  context: InvocationContext,
  options: InvocationOptions,
  cache: ObservationCache,
  command: string[],
  kind: Observation["kind"],
  authenticationFor?: string,
  expectedBefore?: CacheWitness,
): { row: Observation; stdout: Buffer } {
  const { lane, mode, caseName, side, phase, index } = options;
  const env = { ...campaignEnvironment(lane), ...cache.env };
  const suffix = kind === "primary" ? "" : "-format-authentication";
  const label = `${lane}-${mode}-${caseName}-${phase}-${String(index).padStart(2, "0")}-${side}${suffix}`;
  const raw = join(context.output, "raw", label);
  mkdirSync(dirname(raw), { recursive: true });
  mkdirSync(raw);
  const before = cacheWitness(cache.root, context.retention);
  const beforeManifest = retainWitnessManifest(
    context.retention,
    raw,
    "before",
    cache.root,
    before,
  );
  try {
    assert.equal(before.invalid, undefined, "invalid before witness; actual bytes retained");
    if (expectedBefore) stableReceipts(expectedBefore, before);
  } catch (error: unknown) {
    save(join(raw, "preflight-refusal.json"), {
      error: error instanceof Error ? error.message : String(error),
      beforeManifest,
    });
    throw error;
  }
  const supervisor =
    process.platform === "linux" && existsSync("/usr/bin/timeout")
      ? [
          "/usr/bin/timeout",
          "--foreground",
          "--signal=TERM",
          "--kill-after=2s",
          `${context.plan.timeoutSeconds}s`,
          ...command,
        ]
      : [...command];
  const memory = options.memory && kind === "primary";
  if (memory) {
    assert(
      process.platform === "linux" && existsSync("/usr/bin/time"),
      "GNU time required for separate RSS observations",
    );
    supervisor.unshift("/usr/bin/time", "-v", "-o", join(raw, "gnu-time.txt"));
  }
  const json = kind === "format-authentication" || lane !== "check-1-advisory";
  const stdoutFile = join(raw, json ? "stdout.json" : "stdout.txt");
  const captured = captureProcessWithFiles({
    command: [...command],
    supervisor,
    cwd: context.corpus,
    env,
    rawDir: raw,
    stdoutFile,
    stderrFile: join(raw, "stderr.txt"),
    ...(memory ? { rssFile: join(raw, "gnu-time.txt") } : {}),
    observerTimeoutMs: (context.plan.timeoutSeconds + 20) * 1000,
    phase: label,
  });
  const stdout = captured.stdout,
    stderr = captured.stderr;
  const row: Observation = {
    kind,
    lane,
    mode,
    case: caseName,
    side,
    role: context.plan.cases[caseName][side],
    phase,
    index,
    command,
    supervisor,
    environment: env,
    rawDir: raw,
    stdoutFile,
    cwdPhysical: cache.cwdPhysical,
    cacheRoot: cache.root,
    before,
    after: null,
    cacheWitnessError: null,
    elapsedNs: captured.elapsedNs,
    exitCode: captured.status,
    signal: captured.signal,
    error: captured.error,
    stdoutSha256: captured.stdoutSha256,
    stderrSha256: captured.stderrSha256,
    nativeOutcomePath: captured.nativeOutcomePath,
    processCapturePath: captured.captureReceiptPath,
    guardianResultPath: captured.guardianResultPath,
    guardianLauncherPath: captured.guardianLauncherPath,
    beforeManifest,
  };
  if (authenticationFor !== undefined) row.authenticationFor = authenticationFor;
  context.raw.push(row);
  persist(context, row);
  // The native outcome and complete row are saved before the first AFTER-cache read.
  if (captured.maxRssBytes !== undefined) {
    row.maxRssBytes = captured.maxRssBytes;
    persist(context, row);
  }
  let after: CacheWitness | null = null;
  try {
    after = cacheWitness(cache.root, context.retention);
    row.after = after;
    row.afterManifest = retainWitnessManifest(context.retention, raw, "after", cache.root, after);
    if (after.invalid) row.cacheWitnessError = after.invalid.join("\n");
  } catch (error: unknown) {
    row.cacheWitnessError = error instanceof Error ? error.message : String(error);
    persist(context, row);
    throw new AfterProcessSnapshotFailure(
      row.cacheWitnessError,
      cache.root,
      raw,
      captured.nativeOutcomePath,
    );
  }
  persist(context, row);

  assert.equal(row.error, null, "CLI process failure; raw evidence retained");
  assert.equal(row.signal, null, "CLI process signaled; raw evidence retained");
  assert.equal(stderr.length, 0, "unexpected stderr; raw evidence retained");
  assert(after, row.cacheWitnessError ?? "cache witness missing; raw evidence retained");
  assert(
    after.receipts.length > 0 && after.buildInfo.length > 0,
    "actual CLI build info evidence missing",
  );
  assert.equal(after.invalid, undefined, "invalid after witness; actual bytes retained");
  return { row, stdout };
}

function authenticatePacket(context: InvocationContext, row: Observation, stdout: Buffer): void {
  const actual = packet(stdout);
  assert.equal(row.exitCode, actual.errorCount ? 1 : 0, "CLI exit status differs from packet");
  assert.equal(actual.fileCount, context.plan.corpus.fileCount, "frozen file count changed");
  assert.equal(actual.errorCount, context.plan.corpus.errorCount, "frozen error count changed");
  assert.equal(
    actual.warningCount,
    context.plan.corpus.warningCount,
    "frozen warning count changed",
  );
  const hash = sha(encoded(actual));
  assert.equal(hash, context.plan.corpus.packetSha256, "full packet differs from frozen original");
  if (context.baseline === undefined) {
    context.baseline = actual;
    save(join(context.output, "full-packet.json"), actual);
  } else assert.deepEqual(actual, context.baseline, "complete diagnostic packet changed");
  row.packetSha256 = hash;
  persist(context, row);
}

function observe(
  context: InvocationContext,
  options: InvocationOptions,
  cache: ObservationCache,
): Observation {
  const executable = context.executables[context.plan.cases[options.caseName][options.side]];
  const command = [executable, ...campaignArguments(options.lane, context.corpus, context.backend)];
  const primary = capture(context, options, cache, command, "primary");
  assert(primary.row.after);
  if (
    options.mode === "primed" &&
    (options.phase === "timing" ||
      options.phase === "rss" ||
      (options.phase === "prime" && options.index > 0))
  )
    stableReceipts(primary.row.before, primary.row.after);
  if (options.lane === "check-1-advisory") {
    primary.row.defaultSummary = authenticateAdvisorySummary(primary.stdout, context.plan.corpus);
    persist(context, primary.row);
    assert.equal(
      primary.row.exitCode,
      context.plan.corpus.errorCount ? 1 : 0,
      "default CLI exit status differs from frozen counts",
    );
    const authentication = capture(
      context,
      options,
      cache,
      [...command, "--format", "json"],
      "format-authentication",
      primary.row.rawDir,
      primary.row.after,
    );
    assert(authentication.row.after);
    stableReceipts(primary.row.after, authentication.row.before);
    stableReceipts(authentication.row.before, authentication.row.after);
    assert.deepEqual(
      primary.row.environment,
      authentication.row.environment,
      "format probe changed cache environment",
    );
    authenticatePacket(context, authentication.row, authentication.stdout);
    primary.row.authenticationRawDir = authentication.row.rawDir;
    primary.row.authenticatedPacketSha256 = authentication.row.packetSha256;
    persist(context, primary.row);
  } else authenticatePacket(context, primary.row, primary.stdout);
  return primary.row;
}

export function invokeCampaign(
  context: InvocationContext,
  lane: Lane,
  mode: Mode | "probe",
  caseName: CaseName,
  side: Side,
  phase: Phase,
  index: number,
  root: string,
  memory = false,
): Observation {
  root = resolve(root);
  admitRequestedRoot(context, root);
  const options = { lane, mode, caseName, side, phase, index, root, memory };
  if (mode === "fresh") {
    assert(!existsSync(root), "fresh root was already present");
    return withRetainedObservationCache(context.corpus, context.output, (cache) => {
      for (const directory of new Set(Object.values(cache.env)))
        assert.deepEqual(readdirSync(directory), [], "fresh cache is not empty");
      assert.deepEqual(
        cacheWitness(cache.root),
        { receipts: [], buildInfo: [] },
        "fresh cache is not empty",
      );
      return observe(context, options, cache);
    });
  }
  const cache = ownedCache(context, root);
  registerPersistentCache(context.output, cache);
  let failure: unknown;
  try {
    return observe(context, options, cache);
  } catch (error: unknown) {
    failure = error;
    throw error;
  } finally {
    finishPersistentCache(context.output, cache, failure);
  }
}
