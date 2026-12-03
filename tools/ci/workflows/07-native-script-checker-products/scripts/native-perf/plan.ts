/** Prospective native-script-only measurement family. No launches happen here. */
import { createHash } from "node:crypto";
import { CELLS, FIXTURES } from "./fixtures.ts";
import { equal, invariant, sha, source, locks, patchSha256 } from "../native-facts/evidence.ts";
export { source, locks, patchSha256 };
export const TOOLCHAIN = "1.100.0";
export const NODE = "24.14.0";
export const TARGET = "x86_64-unknown-linux-gnu";
export const PROFILE = "ci-opt";
export const EPOCH = "1795532544";
export const ALLOCATOR = "CountingAllocator<mimalloc::MiMalloc>";
export const SEED = "vize-native-script-de46-boundaries-v1";
export const PROBE = "/tmp/native-script-perf/probe";
export const GUEST_CWD = "/tmp/native-script-perf";
export const FIXTURE_PATH = "/tmp/native-script-perf/fixtures.json";
export const LIBC_DISPATCH =
  "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2";
export type Lane = "baseline" | "candidate";
export type Label = Lane | "control-one" | "control-two";
export type Mode = "time" | "observe" | "instruction";
export interface Build {
  readonly id: string;
  readonly lane: Lane;
  readonly instrumented: boolean;
  readonly features: readonly string[];
  readonly argv: readonly string[];
  readonly sourceHead: string;
  readonly sourceTree: string;
}
export const BUILDS: readonly Build[] = Object.freeze(
  (["baseline", "candidate"] as const).flatMap((lane) =>
    [false, true].map((instrumented) => {
      const features = instrumented
        ? ["script-binding-products", "davinci_harness/instruction-counts"]
        : ["script-binding-products"];
      return Object.freeze({
        id: `${lane}-${instrumented ? "instruction" : "normal"}`,
        lane,
        instrumented,
        features,
        sourceHead: source[lane].head,
        sourceTree: source[lane].tree,
        argv: [
          "build",
          "--locked",
          "--profile",
          PROFILE,
          "--target",
          TARGET,
          "-p",
          "vize_atelier_sfc",
          "--features",
          features.join(","),
          "--example",
          "native_script_perf_observer",
          "--message-format=json-render-diagnostics",
        ],
      });
    }),
  ),
);
export interface Block {
  readonly block: number;
  readonly ordinal: number;
  readonly labels: readonly Label[];
}
function score(salt: string, index: number): string {
  return createHash("sha256")
    .update(SEED)
    .update("\0")
    .update(salt)
    .update("\0")
    .update(String(index))
    .digest("hex");
}
function shuffled(salt: string): number[] {
  return Array.from({ length: 31 }, (_, index) => index).sort(
    (a, b) => score(salt, a).localeCompare(score(salt, b)) || a - b,
  );
}
const first = (salt: string) => new Set(shuffled(salt).slice(0, 16));
const bc = first("source-order"),
  aa = first("control-order"),
  group = first("pair-order");
export const SCHEDULE: readonly Block[] = Object.freeze(
  shuffled("block-order").map((block, ordinal) => {
    const pair: Label[] = bc.has(block) ? ["baseline", "candidate"] : ["candidate", "baseline"];
    const control: Label[] = aa.has(block)
      ? ["control-one", "control-two"]
      : ["control-two", "control-one"];
    return Object.freeze({
      block,
      ordinal,
      labels: Object.freeze(group.has(block) ? [...pair, ...control] : [...control, ...pair]),
    });
  }),
);
export interface Invocation {
  readonly mode: Mode;
  readonly label: Label;
  readonly run: number;
  readonly ordinal: number;
}
export const INVOCATIONS: readonly Invocation[] = Object.freeze([
  ...SCHEDULE.flatMap((block) =>
    block.labels.map((label, index) =>
      Object.freeze({
        mode: "time" as const,
        label,
        run: block.block,
        ordinal: block.ordinal * 4 + index,
      }),
    ),
  ),
  ...(["observe", "instruction"] as const).flatMap((mode, modeIndex) =>
    [0, 1, 2].flatMap((run) => {
      const labels: Lane[] = run === 1 ? ["candidate", "baseline"] : ["baseline", "candidate"];
      return labels.map((label, index) =>
        Object.freeze({ mode, label, run, ordinal: 124 + modeIndex * 6 + run * 2 + index }),
      );
    }),
  ),
]);
export function lane(label: Label): Lane {
  return label === "candidate" ? "candidate" : "baseline";
}
export function environment(mode: Mode, actualHome: string): Record<string, string> {
  invariant(actualHome.length > 0 && !actualHome.includes("\0"), "actual HOME is mandatory");
  return mode === "instruction"
    ? {
        PATH: "/usr/bin:/bin",
        HOME: actualHome,
        LANG: "C",
        LC_ALL: "C",
        VIZE_INSTRUCTION_COUNTS: "1",
        MIMALLOC_RESERVE_OS_MEMORY: "128MiB",
        MIMALLOC_PURGE_DELAY: "-1",
        MIMALLOC_VERBOSE: "1",
        GLIBC_TUNABLES: LIBC_DISPATCH,
      }
    : { PATH: "/usr/bin:/bin", HOME: actualHome, LANG: "C", LC_ALL: "C" };
}
export function argv(mode: Mode): readonly string[] {
  const args = [PROBE, mode, FIXTURE_PATH];
  return mode === "instruction"
    ? [
        "/usr/bin/valgrind",
        "--tool=callgrind",
        "--instr-atstart=no",
        "--cache-sim=no",
        "--branch-sim=no",
        "--callgrind-out-file=/tmp/native-script-perf/active.callgrind",
        "--error-exitcode=97",
        ...args,
      ]
    : args;
}
export function plan() {
  return {
    schema: "vize.native-script-performance-plan.v1",
    scope: "source-specific performance preparation",
    closureEvidence: false,
    source,
    locks,
    patchSha256,
    toolchain: TOOLCHAIN,
    node: NODE,
    target: TARGET,
    profile: PROFILE,
    sourceDateEpoch: EPOCH,
    allocator: ALLOCATOR,
    productAllocatorSource: "tools/benchmarks/crates/davinci_harness/src/alloc.rs",
    instructionWindowSource: "tools/benchmarks/crates/davinci_harness/src/instruction.rs",
    commonFeatures: ["script-binding-products"],
    instructionOnlyFeature: "davinci_harness/instruction-counts",
    independentFreshTargets: 4,
    copiedHashedExecutables: 4,
    builds: BUILDS,
    fixtures: FIXTURES,
    fixtureSha256: sha(JSON.stringify(FIXTURES)),
    cells: CELLS,
    cellSha256: sha(JSON.stringify(CELLS)),
    schedule: SCHEDULE,
    scheduleSha256: sha(JSON.stringify(SCHEDULE)),
    invocations: INVOCATIONS,
    counts: {
      fixtures: 25,
      cells: 125,
      pairs: 31,
      processes: 136,
      timingProcesses: 124,
      allocationProcesses: 6,
      instructionProcesses: 6,
      instructionWindows: 750,
      runtimeBindingsPerBindingsPass: 385,
      originalProgramsPerBindingsPass: 32,
      reactiveEdgesPerGraphPass: 108,
      fullCompileRequestsPerPass: 25,
      actualCacheRolesPerColdPass: 32,
      actualCacheRolesPerWarmPass: 32,
    },
    windows: {
      time: "routine-return",
      allocation: "routine-return",
      instructions: "routine-return",
      returnedValueDrop: "outside",
      wireSerialization: "outside",
    },
    cacheScopes: {
      cold: "fresh empty original arena and ScriptParses for each request",
      warm: "actual primed per-case handle; pointer witness required; separate warm family",
    },
    decisionFamily: {
      cells: 125,
      allocation: "all calls/live/peak nonincreasing; three exact repeats each",
      instructions: "all positive named actual Ir nonincreasing; three exact repeats each",
      timingPairs: 31,
      timingRegressionSignThreshold: "1/2500",
      simultaneousUpperRank: 26,
      simultaneousUpperTail: "206368/2147483648",
      controlLowerRank: 6,
      controlUpperRank: 26,
      noTolerance: true,
      noOutlierRemoval: true,
      noRetryToGreen: true,
      timingInconclusiveBlocksQualification: true,
    },
    notes: [
      "Only original-owner products and genuine complete SFC requests are measured.",
      "Instruction feature behavior must equal each normal build and the other source on the complete wire.",
      "Common normal profile and full feature graphs are evidence, never inferred from labels.",
      "No process-start or whole-project startup claim is made.",
    ],
  };
}
export function validatePlan(value: unknown): void {
  equal(value, plan(), "frozen native-script performance plan changed");
  invariant(
    FIXTURES.length === 25 &&
      CELLS.length === 125 &&
      INVOCATIONS.length === 136 &&
      BUILDS.length === 4,
    "positive family counts changed",
  );
}
