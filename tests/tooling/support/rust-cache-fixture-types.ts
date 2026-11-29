// Shapes the sticky-cache fixture reads from action.yml, builds for the
// action and reads back from the fake backend's trace.

export interface CacheStep {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
}

export interface CacheEvent {
  repository: { full_name: string; default_branch: string };
  ref: string;
  deleted: boolean;
  pull_request?: { number: number };
  merge_group?: { head_sha: string };
}

export interface CacheContext {
  eventName: string;
  ref: string;
  repository: string;
  sourceSha: string;
  checkoutSha: string;
  runnerEnvironment: string;
  runnerOs: string;
  runnerArch: string;
  role: string;
  suffix: string;
  targetPath: string;
  /** Usually a {@link CacheEvent}; malformed-event tests pass other values. */
  event: unknown;
  secondaryRole?: string;
  secondarySuffix?: string;
  secondaryPath?: string;
  restoreTrusted?: boolean;
}

/** What {@link CacheFixture.context} builds: a well-formed event. */
export interface FixtureContext extends CacheContext {
  event: CacheEvent;
}

export interface CacheFixture {
  cwd: string;
  sha: string;
  git: (...args: string[]) => string;
  context: (eventName?: string, ref?: string) => FixtureContext;
}

export interface CacheActionOptions {
  mountFailures?: readonly string[];
  hit?: boolean | "partial";
  nestedPost?: boolean;
  storedCache?: boolean;
  secondaryWorkload?: boolean;
  steps?: readonly CacheStep[];
}

export type ExpressionValue = string | boolean;
export type StepOutputs = Record<string, Record<string, string>>;

export interface BackendRequest {
  kind: string;
  name: string;
  key?: ExpressionValue;
  path?: ExpressionValue;
  commit?: ExpressionValue;
  fail?: boolean;
  lookup?: ExpressionValue;
  hit?: boolean | "partial";
  restoreOnly?: boolean;
  storedCache?: boolean;
  restorePrefix?: ExpressionValue;
  pathExpression?: string;
}

/** One line the fake backend appends to trace.jsonl. */
export interface CacheTraceRow {
  kind: string;
  name: string;
  pid: number;
  key?: string;
  path?: string;
  commit?: string;
  version?: string;
  fail?: boolean;
  mounted?: boolean;
  lookup?: string | boolean;
  hit?: boolean | "partial";
  matchedKey?: string;
  restoreOnly?: boolean;
  storedCache?: boolean;
  restorePrefix?: string;
  restoredArtifact?: string;
  before?: string | null;
  artifact?: string;
  saved?: string | null;
  warning?: string;
  pathExpression?: string;
}

export interface CacheActionResult {
  status: number;
  outputs: StepOutputs;
  trace: CacheTraceRow[];
}

/** The parts of setup-rust-sticky-cache/action.yml the fixture executes. */
export interface CacheAction {
  runs: { steps: CacheStep[] };
}
