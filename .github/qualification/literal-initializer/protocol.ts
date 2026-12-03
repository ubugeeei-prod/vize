export const sources = {
  base: { sha: "2217833dea32907f4b4fe933bd62c6dd01ea0648", tree: "95377e43842f2df79ebc414cb9effa43c123b7ab" },
  head: { sha: "fd06a102c1bb541d5e8d1af6783bcab62fc5abbd", tree: "140f9791ddb718d32a62f579d98cba1b9227590b" },
} as const;
export type Role = keyof typeof sources;
export const patchSha256 = "f68c090531991bcfd68ee8b28c9cf82797198b3c3d1bbbeb7fc7f118a8c10bda";
export const locks = [
  ["Cargo.lock", "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941"],
  ["crates/vize_incremental/providers/graph/Cargo.lock", "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282"],
  ["editors/zed/Cargo.lock", "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726"],
  ["tests/formal/creusot/Cargo.lock", "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274"],
] as const;
export const ownerFiles = [
  ["observer.rs", "254b76f5f0b942761eac42f8f58fb25570c43e4baafa12455fe1bb6ded830fb1"],
  ["budget.ts", "cf4219cd0e3a7dc0c616561733ad75e95407466ec27214ad7dfd66c42617566c"],
  ["budget-fixture.ts", "70bf03ed54189caef9537a33db20bcc7aecb55cbe151d8a445d9dbdc6a069d6e"],
  ["budget.test.ts", "307a8ad5629372366535a3a8422dab716d301d3f4800eb504618b0f04586796f"],
  ["controller.ts", "d4938506f1214ddb3b5f6be38d752481a6f3dcfe5a0e3f0e8441278443f2ae89"],
  ["controller-fixture.ts", "11c5e6f1bf8bc11208473eaf5141065c5cbb7a5d27d5e4afaccd3cfa24c4b1c8"],
  ["controller.test.ts", "e1965e53e53590c89b9a4adb0af5e58a2a1d222d2e1f9cea82a059fc65fbe366"],
  ["archive-hashes.ts", "cf4ff08687e6bf75b43b440827e2be019de2713300582c328ec194bd054eb382"],
] as const;
export const parserSha256 = "d706aad90a1ab3c26974c7001c8a1bd006258968a858be918f352fde126ab5e3";
export const counts = [0, 1, 4, 8, 9, 16, 64] as const;
export const ids = [
  ...counts.flatMap(count => [`direct-supported-${count}`, `direct-mixed-${count}`]),
  ...[1, 9, 64].flatMap(count => [`editor-ordinary-${count}`, `editor-setup-${count}`]),
];
export const orders = [["base", "head"], ["head", "base"], ["base", "head"]] as const;
export const features = "experimental-literal-products,micro-profiling,davinci_harness/instruction-counts";
export const example = "literal_initializer_observer";
export const buildArgs = ["build", "--locked", "--release", "-p", "vize_maestro", "--features", features, "--example", example, "--message-format=json-render-diagnostics"] as const;
export const libcDispatch = "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2";
export const guest = { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", MIMALLOC_RESERVE_OS_MEMORY: "128MiB", MIMALLOC_PURGE_DELAY: "-1", MIMALLOC_VERBOSE: "1", GLIBC_TUNABLES: libcDispatch } as const;
export const protocol = {
  schema: "vize.literalInitializerSourceObservation.v2", sources, patchSha256, locks, ownerFiles, parserSha256,
  sourceOverlay: "exactly one identical untracked Maestro example plus one node_modules symlink to the identical physical driver provider; symlink kind, exact target and real target checked before/after/final; no tracked source or manifest changes",
  profile: "release", features, buildArgs, allocator: "actual counting mimalloc",
  prospectiveHost: "blacksmith-16vcpu-ubuntu-2404; jobs8; unchanged from failed47210773362 and fixed before this prospective source/protocol comparison",
  allocatorProtocol: "counting-mimalloc-reserve128m-preinit64m-purgeoff-v1",
  observerKinds: { direct: "original Program retained outside window; constructor, prove, independent check and owned rows inside", editor: "actual document open, snapshot capture, Vue descriptor, prepare and publish; full owned editor packet" },
  primitiveCoverage: "direct cycles all9 annotation/literal pairs; editors cycle number←boolean/string←number/boolean←string mismatches",
  cases: ids, caseCount: 20, orders, repeats: 3, modes: ["allocations", "instructions"],
  commandCount: 12, namedInstructionWindows: 120, nativeAllocationPackets: 120,
  zeroTerminationDumps: 6, packetCount: 240,
  perProcessProducts: { directRows: 238, directJudgments: 204, directOutsideSlots: 34, editorTypeErrors: 148, editorLintDiagnostics: 148, editorHovers: 6 },
  decision: "all complete packets equal; every candidate allocation/live/peak no greater than its paired baseline; EACH of three candidate Ir repeats no greater than EACH of three baseline Ir repeats per case (all 180 comparisons); no tolerance, discarded sample, retry, selected draw, minimum or average",
  causalProtocolChange: "47210773362 remains FAILED under its original exact-repeat protocol and stable empty-case regression; independent raw attribution isolated within-source two-Ir variation to an unchanged 176-byte Mutation copy in actual DocumentStore.open; this prospective protocol keeps that entire copy/window/env/parser and compares all nine source-repeat pairs rather than requiring identical within-source repeats; no historical data can qualify this source",
  causalSourceChange: "47221698149 remains FAILED: canonical refusal sharing alone left the empty-case constructor codegen unchanged and did not fix its one-Ir increase; this source adds an ordinary inline hint to the general L2 forwarding constructor; its actual effect is unproven until fresh measurement under the unchanged v2 gates",
  poststate: "all final source/provider/lock/tool/driver receipts captured before aggregate performance acceptance or refusal",
  guest, buildSourceDateEpoch: "1795532544", rust: "1.100.0", node: "24.14.0",
  budgetReuse: "8a15781296b725703de6f5c0931f89635aa9f62e; actual three Linux controls required anew before Cargo",
  actualLinuxControls: 3, actualWholeControllerControls: 1, pureEvidenceControls: 14,
  wholeController: "same first-step absolute thirty-minute deadline wraps all Node processing; raw FD streams and owned-group finalization retained before five-minute archive",
  defaultActivation: false, wholeNativeScriptCompletion: false,
} as const;
