/** Source-only registration draft. Importing this file never builds or invokes NAPI. */
import type { JsxCompileOptionsNapi } from "../../npm/native/index.d.ts";

export const targets = ["native-vdom", "babel-vdom", "vapor", "vdom-ssr", "vapor-ssr"] as const;
export type Target = (typeof targets)[number];
export type Role = "base" | "head";
export type ComparisonKind = "ab" | "aa" | "hh";
export interface Pair {
  block: number;
  kind: ComparisonKind;
  ordinal: number;
  order: readonly [Role, Role];
}

/** Normal public API options, not Rust test-config reconstruction or CLI translation. */
export function normalNapiOptions(target: Target): JsxCompileOptionsNapi {
  return {
    lang: "jsx",
    jsxMode: target === "vapor" || target === "vapor-ssr" ? "vapor" : "vdom",
    jsxCompat: target === "babel-vdom" ? "babel" : "native",
    ssr: target === "vdom-ssr" || target === "vapor-ssr",
    sourceMap: false,
  };
}

/** Six fixed ABBA blocks; adjacent AA/HH controls describe order drift only. */
export const proposedPairs: readonly Pair[] = Array.from({ length: 6 }, (_, block) => {
  const ab: Pair[] = [
    { block, kind: "ab", ordinal: 2 * block, order: ["base", "head"] },
    { block, kind: "ab", ordinal: 2 * block + 1, order: ["head", "base"] },
  ];
  const aa: Pair = { block, kind: "aa", ordinal: block, order: ["base", "base"] };
  const hh: Pair = { block, kind: "hh", ordinal: block, order: ["head", "head"] };
  return block % 2 === 0 ? [aa, ...ab, hh] : [hh, ...ab, aa];
}).flat();

export const draft = {
  schema: "vize.jsx-public-napi-ab-draft",
  version: 1,
  execution: "HOLD",
  lifecycleKernel: "3feac3de4fd045eb1d2427fccdd0b8aa730547fa",
  historicalController: "755c889886c6a186090ee8cf0bdc328fc6aa8ed8",
  sourcePins: { base: null, head: null, fourLockSha256: null, installedSupplierSha256: null },
  publicPreflight: {
    callsPerImage: 20,
    totalCallsAcrossTwoImages: 40,
    callsOutsideTiming: true,
    originalInputsAndFullPackets: {
      registration: "preflight-source.json",
      sourceCommit: "d8440544139f004a86b546d6c86c96e1b2a6e188",
      packetsSha256: "057e880d3fdca6d8026cd0032f0d1699c088611a5afea13424ccae8056ac120a",
      receiptSha256: "df9fa3f34325bdf49caf21c1f295437da6b43be533e8520b27d6b478320f2900",
      actualBasePolicy:
        "all20 full original packets exact; any upstream difference refuses/reviews",
    },
    intendedFatalAndPromoted: {
      head: { exact: 14, nativeFatalSuppressed: 4, nativePromoted: 2 },
      comparator: "validateOriginalAdmissionPackets",
    },
    frozenActualHeadFullPackets: null,
  },
  measurement: {
    endpoint:
      "normal public compileJsx(source, options), including FFI and returned-code/diagnostic/style conversion",
    priorRustEndpointEquivalent: false,
    packetFields: ["code", "map", "errors", "warnings", "scopedStyles"],
    rows: 15,
    callsPerRow: { initialUntimed: 1, warmup: 50, batches: 3, timedPerBatch: 500, total: 1551 },
    callsPerProcess: { initialUntimed: 15, warmup: 750, timed: 22500, total: 23265 },
    proposedProcesses: 48,
    proposedTotalCalls: { initialUntimed: 720, warmup: 36000, timed: 1080000, total: 1116720 },
    innerTimerAndExactConsumption: null,
    guardianOuterWallEndpoint:
      "spawn boundary to first direct-child-close; includes in-interval PID custody; unchanged lifecycle kernel",
    guardianWallAndRssPrimary: null,
  },
  inference: {
    execution: "HOLD",
    ratioLimit: 1,
    regressionTolerance: 0,
    primaryRows: 15,
    familywiseAlpha: "1/20",
    alphaPerRowIfOnly15Endpoints: "1/300",
    alphaPerEndpointIfWallAndRssAlsoPrimary: "1/340",
    chosenEndpointsAndFixedSampleInference: null,
    inherited12EndpointAlphaInvalidHere:
      "existing kernel statistics uses 1/240, not a valid 15-row family registration",
    aaHh: "descriptive only; no drift subtraction, threshold relaxation, sample exclusion or favorable rerun",
  },
  build: {
    owner: "npm/native/scripts/build-local.mts --release",
    normalScript: "npm/native/package.json#scripts.build",
    outerBuildArgv: ["node", "./scripts/build-local.mts", "--release"],
    requestedToolchain: {
      node: "v24.14.0",
      rustc: "1.100.0",
      cargo: "1.100.0",
      host: "x86_64-unknown-linux-gnu",
    },
    reportingOnlyInnerSuffix: ["--", "--message-format=json-render-diagnostics"],
    profile:
      "source-owned release: opt3/fatLTO/CGU1/unwind/debugfalse/debugassertfalse/overflowfalse/incrementalfalse",
    explicitFeatures: ["napi", "legacy"],
    observedExpectedFeatures: ["default", "glyph", "legacy", "napi"],
    targets:
      "two distinct never-created CARGO_TARGET_DIR paths; no target or native image reused across source switches",
    sourceCheckouts:
      "distinct immutable physical base/head checkouts, one source-bound capture request/attempt each",
    nativeLoading:
      "separate registered untimed normal-wrapper subprocess; actual loaded path/hash/token must equal retained Cargo/.node copies",
  },
  cache: {
    lifecycle: "reuse original physical-root/pending/retained/failure/archive kernel unchanged",
    endpointSpecificWitnessAndEmptyRootPolicy: null,
    noClaim:
      "typechecker tsbuildinfo/nonempty-receipt acceptance is inapplicable to stateless JSX compileJsx",
  },
  executionPrerequisites: [
    "root freezes actual central merged source pins and all four .19-safe lock hashes",
    "review complete normal NAPI supplier/owner hook and exact reporting-only delta",
    "freeze final actual base/head20 public packets under registered original input/policy; preserve original pins and fatal/promoted contract",
    "review all15 primary row endpoints, wall/RSS scope, fixed sample inference and multiplicity before data",
    "freeze complete source-owned optimized build toolchain/normal wrapper loader identity and cache witness contract",
    "review finite schedule and inner public API timer/consumption endpoint before execution",
  ],
} as const;
