export type CompilerKind = "vue" | "vize";

export interface DevEdit {
  sawChange: boolean;
  sawRestore: boolean;
  hookCalls?: number;
  hookMs: number;
  clientMs?: number;
  ssrMs?: number;
  servedMs: number;
  outputs: number;
  clientCarrying: number;
  ssrCarrying: number;
}

export interface DevRun {
  startMs: number;
  firstLoad: { clientMs: number; ssrMs: number; componentUrl?: string };
  componentEdit: DevEdit;
  typeEdit: DevEdit;
}

export interface MeasuredVariant {
  id: string;
  label: string;
  setting?: string;
  cpuMedianMs?: number | null;
  rssMedianKb?: number | null;
  medianMs: number;
  runs: number[];
  throughput?: string;
  devRuns?: DevRun[];
  correctness?: { status: number; diagnosticCount: number };
}

export interface MeasuredSurface {
  id: string;
  label: string;
  files: number;
  bytes: number;
  variants: MeasuredVariant[];
  baselineId: string | null;
  vizeSingleId: string | null;
  vizeMaxId: string;
  primarySpeedup?: number | null;
  outputsCarryingEdit?: Record<string, { client: number; ssr: number; outputs: number }>;
}

export interface BenchmarkSnapshot {
  generatedAt: string;
  commit: { sha: string; runUrl: string };
  runner: {
    label: string;
    platform: string;
    arch: string;
    cpuCount: number;
    cpuModel?: string;
    node?: string;
  };
  settings: { runs: number; warmups: number };
  versions: Record<string, string | null>;
  surfaces: MeasuredSurface[];
  /** The type check at each measured project size, smallest first, same commit and runner. */
  typecheckScaling?: MeasuredSurface[];
}

export interface PortableSnapshot extends BenchmarkSnapshot {
  schemaVersion: number;
  kind: string;
  release: string;
  versions: Record<string, string>;
  settings: { runs: number; warmups: number; components: number; barrelModules: number };
  packageLockSha256: string;
  devRuns: Record<string, DevRun[]>;
}
