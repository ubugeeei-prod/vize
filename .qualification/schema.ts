import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BinaryRecord, SourceRecord, Side } from "./types.ts";
export type Guard<T> = (value: unknown) => value is T;
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export const string = (value: unknown): value is string => typeof value === "string";
export const natural = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(string);
const hash = (value: unknown): value is string => string(value) && /^[a-f0-9]{64}$/u.test(value);
const source = (value: unknown): value is string => string(value) && /^[a-f0-9]{40}$/u.test(value);
function stringMap(value: unknown): value is Record<string, string> {
  return object(value) && Object.values(value).every(string);
}
function pair<T>(value: unknown, guard: Guard<T>): value is Record<Side, T> {
  return object(value) && Object.keys(value).length === 2 && guard(value.base) && guard(value.head);
}
export function readJson<T>(filename: string, guard: Guard<T>): T {
  const value: unknown = JSON.parse(readFileSync(filename, "utf8"));
  assert(guard(value), `invalid JSON schema: ${filename}`);
  return value;
}
export function isSourceRecord(value: unknown): value is SourceRecord {
  if (
    !object(value) ||
    !source(value.head) ||
    !source(value.tree) ||
    !object(value.functions) ||
    !(object(value.sourceFiles) && Object.values(value.sourceFiles).every(hash)) ||
    !hash(value.allocatorPreambleSha256) ||
    !hash(value.probeSha256) ||
    !string(value.profile) ||
    !string(value.scope)
  )
    return false;
  return Object.values(value.functions).every(
    (fn) =>
      object(fn) &&
      string(fn.file) &&
      hash(fn.sha256) &&
      string(fn.source) &&
      hash(fn.observerSha256) &&
      (fn.scope === undefined || string(fn.scope)),
  );
}
export const isSourceRecords = (value: unknown): value is Record<Side, SourceRecord> =>
  pair(value, isSourceRecord);
export function isBinaryRecord(value: unknown): value is BinaryRecord {
  return (
    object(value) &&
    object(value.probe) &&
    string(value.probe.path) &&
    hash(value.probe.sha256) &&
    object(value.cli) &&
    string(value.cli.path) &&
    string(value.cli.sourcePath) &&
    hash(value.cli.sha256) &&
    natural(value.cli.bytes) &&
    object(value.libraries) &&
    Object.values(value.libraries).every(
      (lib) => object(lib) && string(lib.path) && hash(lib.sha256),
    ) &&
    strings(value.probeCompileCommand)
  );
}
export const isBinaryRecords = (value: unknown): value is Record<Side, BinaryRecord> =>
  pair(value, isBinaryRecord);
export type Label = "A1" | "A2" | "B";
export type Schedule = {
  kernel: Record<string, Label[][]>;
  discoveryCli: Record<string, Label[][]>;
  fullCli: Record<string, Label[][]>;
};
export function isSchedule(value: unknown): value is Schedule {
  return (
    object(value) &&
    [value.kernel, value.discoveryCli, value.fullCli].every(
      (group) =>
        object(group) &&
        Object.values(group).every(
          (rows) =>
            Array.isArray(rows) &&
            rows.length === 18 &&
            rows.every(
              (row) =>
                Array.isArray(row) &&
                row.length === 3 &&
                row.every((label) => label === "A1" || label === "A2" || label === "B"),
            ),
        ),
    )
  );
}
export type Kernel = { nanos: number; packet: string; iterations: number };
export function isKernel(value: unknown): value is Kernel {
  return (
    object(value) &&
    natural(value.nanos) &&
    value.nanos > 0 &&
    string(value.packet) &&
    natural(value.iterations) &&
    value.iterations > 0
  );
}
export type CorpusReference = {
  files: { path: string; bytes: number; sha256: string }[];
  links: { path: string; target: string }[];
};
export function isCorpusReference(value: unknown): value is CorpusReference {
  return (
    object(value) &&
    Array.isArray(value.files) &&
    value.files.every(
      (file) => object(file) && string(file.path) && natural(file.bytes) && hash(file.sha256),
    ) &&
    Array.isArray(value.links) &&
    value.links.every((link) => object(link) && string(link.path) && string(link.target))
  );
}
export type ControlWitness = {
  cliBefore: string;
  cliAfter: string;
  child: { status: number; signal: null; error: null };
  files: { key: string | null }[];
};
export function isControlWitness(value: unknown): value is ControlWitness {
  return (
    object(value) &&
    hash(value.cliBefore) &&
    hash(value.cliAfter) &&
    object(value.child) &&
    natural(value.child.status) &&
    value.child.signal === null &&
    value.child.error === null &&
    Array.isArray(value.files) &&
    value.files.every((file) => object(file) && (file.key === null || string(file.key)))
  );
}
export type CacheReceipt = { cache: { root: string; emptyBefore: boolean } };
export function isCacheReceipt(value: unknown): value is CacheReceipt {
  return (
    object(value) &&
    object(value.cache) &&
    string(value.cache.root) &&
    typeof value.cache.emptyBefore === "boolean"
  );
}
export type Tsconfig = { compilerOptions: { paths: { vue: string[] } } };
export function isTsconfig(value: unknown): value is Tsconfig {
  return (
    object(value) &&
    object(value.compilerOptions) &&
    object(value.compilerOptions.paths) &&
    strings(value.compilerOptions.paths.vue)
  );
}

export type Artifact = {
  reason?: string;
  target?: { name?: string; kind?: string[] };
  executable?: string | null;
  features?: string[];
  profile?: {
    test?: boolean;
    opt_level?: string;
    debug_assertions?: boolean;
    overflow_checks?: boolean;
  };
  filenames?: string[];
  linked_paths?: string[];
};
export function isArtifact(value: unknown): value is Artifact {
  if (
    !object(value) ||
    !string(value.reason) ||
    !["compiler-artifact", "compiler-message", "build-script-executed", "build-finished"].includes(
      value.reason,
    )
  )
    return false;
  if (
    value.reason === "compiler-artifact" &&
    (!object(value.target) ||
      !string(value.target.name) ||
      !strings(value.target.kind) ||
      value.target.kind.length === 0 ||
      !object(value.profile) ||
      typeof value.profile.test !== "boolean" ||
      !string(value.profile.opt_level) ||
      typeof value.profile.debug_assertions !== "boolean" ||
      typeof value.profile.overflow_checks !== "boolean" ||
      !strings(value.filenames) ||
      !strings(value.features) ||
      (value.executable !== null && !string(value.executable)))
  )
    return false;
  if (value.reason === "build-script-executed" && !strings(value.linked_paths)) return false;
  if (value.reason === "build-finished" && typeof value.success !== "boolean") return false;
  if (value.reason === "compiler-message" && !object(value.message)) return false;
  if (
    value.target !== undefined &&
    (!object(value.target) ||
      (value.target.name !== undefined && !string(value.target.name)) ||
      (value.target.kind !== undefined && !strings(value.target.kind)))
  )
    return false;
  if (
    value.profile !== undefined &&
    (!object(value.profile) ||
      (value.profile.test !== undefined && typeof value.profile.test !== "boolean") ||
      (value.profile.opt_level !== undefined && !string(value.profile.opt_level)) ||
      (value.profile.debug_assertions !== undefined &&
        typeof value.profile.debug_assertions !== "boolean") ||
      (value.profile.overflow_checks !== undefined &&
        typeof value.profile.overflow_checks !== "boolean"))
  )
    return false;
  return (
    (value.filenames === undefined || strings(value.filenames)) &&
    (value.linked_paths === undefined || strings(value.linked_paths)) &&
    (value.features === undefined || strings(value.features)) &&
    (value.executable === undefined || value.executable === null || string(value.executable))
  );
}

export type CompilerIdentity = {
  path: string;
  sha256: string;
  version: string;
  sysroot: string;
  target: string;
  targetLibdir: string;
};
export function isCompilerIdentity(value: unknown): value is CompilerIdentity {
  return (
    object(value) &&
    string(value.path) &&
    hash(value.sha256) &&
    string(value.version) &&
    string(value.sysroot) &&
    string(value.target) &&
    string(value.targetLibdir)
  );
}
export type LibraryEvidence = { path: string; sha256: string; artifact: Artifact };
export function isLibraryEvidence(value: unknown): value is LibraryEvidence {
  return (
    object(value) &&
    string(value.path) &&
    hash(value.sha256) &&
    isArtifact(value.artifact) &&
    value.artifact.reason === "compiler-artifact" &&
    value.artifact.filenames?.includes(value.path) === true
  );
}
export type RetainedCli = {
  source: string;
  tree: string;
  cli: BinaryRecord["cli"];
  artifact: Artifact;
  compiler: CompilerIdentity;
  libraries: Record<string, LibraryEvidence>;
  procMacros: LibraryEvidence[];
};
export function isRetainedCli(value: unknown): value is RetainedCli {
  return (
    object(value) &&
    source(value.source) &&
    source(value.tree) &&
    object(value.cli) &&
    string(value.cli.path) &&
    string(value.cli.sourcePath) &&
    hash(value.cli.sha256) &&
    natural(value.cli.bytes) &&
    value.cli.bytes > 0 &&
    isArtifact(value.artifact) &&
    value.artifact.reason === "compiler-artifact" &&
    value.artifact.target?.name === "vize" &&
    value.artifact.target.kind?.length === 1 &&
    value.artifact.target.kind[0] === "bin" &&
    value.artifact.executable === value.cli.sourcePath &&
    value.artifact.features?.join(",") === "default,glyph,maestro" &&
    value.artifact.profile?.test === false &&
    value.artifact.profile.opt_level === "3" &&
    value.artifact.profile.debug_assertions === false &&
    value.artifact.profile.overflow_checks === false &&
    isCompilerIdentity(value.compiler) &&
    object(value.libraries) &&
    Object.values(value.libraries).every(isLibraryEvidence) &&
    Array.isArray(value.procMacros) &&
    value.procMacros.every(isLibraryEvidence)
  );
}
