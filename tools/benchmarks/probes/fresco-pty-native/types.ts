import type { SpawnSyncOptionsWithStringEncoding } from "node:child_process";
export type ProfileName = "release" | "ci-opt";
export type CommandOptions = Omit<SpawnSyncOptionsWithStringEncoding, "encoding">;
export interface CargoLockPackage {
  name: string;
  version: string;
  source?: string;
  checksum?: string;
}
export type CargoLockField = keyof CargoLockPackage;
export interface DependencyIdentity {
  packages: number;
  identities: "all-existing-packages-match-source-lock-v1";
}
