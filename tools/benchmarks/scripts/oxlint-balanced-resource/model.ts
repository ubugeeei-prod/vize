import type { FileIdentity, Resources } from "./invariants.ts";
import type { Observation } from "./statistics.ts";
import type { Variant } from "./design.ts";

export interface Plan {
  readonly schema: "vize.oxlint.balanced-resource-execution.v1";
  readonly designSha256: string;
  readonly driver: string;
  readonly driverSha: string;
  readonly sources: Readonly<Record<Variant, string>>;
  readonly packages: Readonly<Record<Variant, string>>;
  readonly engine: string;
  readonly image: string;
  readonly receipt: string;
  readonly preload: string;
  readonly corpus: string;
  readonly expectedNativeFilenames: string;
  readonly out: string;
  readonly authorities: readonly FileIdentity[];
  readonly sourceManifests: Readonly<Record<Variant, string>>;
  readonly providerManifest: string;
  readonly driverManifest: string;
  readonly machine: Readonly<Record<string, unknown>>;
  readonly workflow: Readonly<Record<string, string>>;
}

export interface ProcessPacket {
  readonly id: string;
  readonly variant: Variant;
  readonly phase: "preflight" | "warmup" | "measured";
  readonly predecessorVariant: Variant | null;
  readonly command: readonly string[];
  readonly cwd: string;
  readonly config: string;
  readonly status: number | null;
  readonly signal: string | null;
  readonly error: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly nativeRaw: string;
  readonly resources: Resources | null;
  readonly observation: Observation | null;
}

export interface Cohort {
  readonly schema: "vize.oxlint.balanced-resource-cohort.v1";
  readonly designSha256: string;
  readonly planSha256: string;
  readonly preflightSha256: string;
  readonly records: ProcessPacket[];
  completed: boolean;
  failure: string | null;
}
