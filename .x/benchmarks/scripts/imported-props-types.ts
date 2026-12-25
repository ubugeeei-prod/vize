import type * as Native from "../../../npm/native/index.js";
import type { CpuInfo } from "node:os";

export type NativeApi = Pick<
  typeof Native,
  | "beginTypeResolutionBatch"
  | "compileSfcBatchWithResults"
  | "compileSfcBatchForTargets"
  | "getNativeBuildToken"
>;
export type FileInput = Native.BatchFileInputNapi;
export type FileResult = Native.BatchFileResultNapi;
export type BatchOptions = Native.BatchCompileOptionsNapi;
export type ExpectedDependencies = string[] | Record<string, string[]>;
export type SourceRole = "base" | "head" | "aa";
export type PropsMode = "inline" | "local" | "barrel" | "unique" | "separate" | "pug";
export interface StabilityWindow {
  close(): void;
}
export interface MeasureApi<Row> {
  beginTypeResolutionBatch(): StabilityWindow;
  compileSfcBatchWithResults(
    files: FileInput[],
    options: BatchOptions,
  ): {
    failedCount: number;
    successCount: number;
    results: Row[];
    timeMs: number;
  };
}
export interface FreshnessRow {
  errors: string[];
  code: string;
}
export interface FreshnessApi {
  beginTypeResolutionBatch(): StabilityWindow;
  compileSfcBatchWithResults(
    files: FileInput[],
    options: BatchOptions,
  ): { results: FreshnessRow[] };
}
export interface PrototypeApi {
  compileSfcBatchWithResults(files: FileInput[], options: BatchOptions): unknown;
  compileSfcBatchForTargets(
    files: FileInput[],
    options: BatchOptions,
    targets: Native.BatchCompileTargetNapi[],
  ): unknown;
}
export interface EditApi {
  compileSfcBatchForTargets(
    files: FileInput[],
    options: BatchOptions,
    targets: Native.BatchCompileTargetNapi[],
  ): { targets: { failedCount: number; results: { errors: string[] }[] }[] };
}
export interface Measurement<Row> {
  startNs: string;
  endNs: string;
  wallMs: number;
  cpuMs: number;
  calls: number;
  nativeCoreMs: number;
  packets: Row[][];
  rssBytes: number;
  maxRssKiB: number;
}
export interface OutputFingerprint {
  sha256: string;
  first: FileResult[];
  files: { path: string; sha256: string }[][];
}
export interface NativePhase extends Omit<Measurement<FileResult>, "packets"> {
  packets?: undefined;
  output: OutputFingerprint;
}
export interface NativeReceipt {
  bindingSha256: string;
  buildToken: string | null;
  threads?: string;
  cold: NativePhase;
  warm: NativePhase;
  /** Each standalone compile of one edited component, after the warm phase. */
  editWallMs: number[];
  targetParity: unknown;
  prototypeIsolation: { intercepted: number };
  compatibility: { sha256: string; packets: unknown[] };
  freshness: unknown;
}
export interface VuePhase {
  wallMs: number;
  cpuMs: number;
  sha256: string;
}
export interface VueReceipt {
  cold: VuePhase;
  warm: VuePhase;
}
export type PhaseMetrics = Pick<
  NativePhase,
  "wallMs" | "cpuMs" | "calls" | "nativeCoreMs" | "rssBytes" | "maxRssKiB"
>;
export interface Sample {
  mode: PropsMode;
  modules: number;
  round: number;
  threads: number;
  chunk: number;
  side: SourceRole;
  receipt: string;
  cold: PhaseMetrics;
  warm: PhaseMetrics;
  /** The median standalone compile of one edited component, where measured. */
  editMs?: number;
}
export interface OracleSample extends VueReceipt {
  mode: PropsMode;
  modules: number;
  round: number;
}
export interface SourceBuild {
  root: string;
  sha: string;
  tree: string;
  token: string;
  target: string;
  cargoArgs: string[];
  rustc: string;
  lockSha256: string;
  declarations?: Record<string, unknown>[];
  image?: string;
  imageSha256?: string;
}
export type RunProgram = (
  program: string,
  args: string[],
  cwd: string,
  name: string,
  extra?: Record<string, string>,
) => string;
export interface ClockInterval {
  startNs: string;
  endNs: string;
}
export interface Report {
  schema: string;
  status: "attempt" | "measured";
  node: string;
  machine: {
    platform: NodeJS.Platform;
    arch: string;
    cpus: CpuInfo[];
    availableParallelism: number;
  };
  fixture: {
    generatorSha256: string;
    components: number;
    environments: number;
    uniqueScriptsControl: boolean;
    uniqueDependenciesControl: boolean;
    pugIncludesControl: boolean;
  };
  recipe: {
    profile: string;
    features: string;
    threads: number[];
    chunks: number[];
    rounds: number;
    sources: SourceRole[];
  };
  sources: Partial<Record<SourceRole, SourceBuild>>;
  observables?: Partial<
    Record<
      SourceRole,
      {
        receipt: string;
        bindingSha256: string;
        buildToken: string | null;
        controls: unknown;
      }
    >
  >;
  samples: Sample[];
  vue: OracleSample[];
  oracleLockSha256?: string;
}
