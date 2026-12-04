export const sources = {
  base: {
    sha: "9ace416e0613c90cca5c536e02e7472d4c62840c",
    tree: "ab2b88c01d211187b7f527ebd686d338d11cf534",
  },
  head: {
    sha: "67d467d89692eb376496781f3b1c70c8a1e485a4",
    tree: "371d6f6b378a5b3a5318c2a736289aac21416221",
  },
} as const;
export type Role = keyof typeof sources;
export const patchSha256 = "8613f9ae52ec5dd4bcda931e88db92405482f8fcb31f1a429695261861d29495";
export const locks = [
  ["Cargo.lock", "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941"],
  [
    "crates/vize_incremental/providers/graph/Cargo.lock",
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  ],
  ["editors/zed/Cargo.lock", "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726"],
  [
    "tests/formal/creusot/Cargo.lock",
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
  ],
] as const;
export const ownerFiles = [
  ["formatter_instructions.rs", "a35a16fb5506e967769457ab32af75db2f2c9f823ec32587f41ab027912300dc"],
  ["budget.ts", "cf4219cd0e3a7dc0c616561733ad75e95407466ec27214ad7dfd66c42617566c"],
  ["budget-fixture.ts", "70bf03ed54189caef9537a33db20bcc7aecb55cbe151d8a445d9dbdc6a069d6e"],
  ["budget.test.ts", "307a8ad5629372366535a3a8422dab716d301d3f4800eb504618b0f04586796f"],
  ["controller.ts", "809c1542f0e87a5b8762855af953ad7843b1e5e9cb55c31427cefa1b5c5adc95"],
  ["controller-fixture.ts", "de42f1ee0de1121ed6bb06ca9377abb61c3ee90c40a63a4227e133fe512c4cfa"],
  ["controller.test.ts", "cb1c5154fd853f6c2779505ec64159fc56dd5a1c2f2ffd021f442ac379c41e04"],
  ["archive-hashes.ts", "ec502b7dd776d3423b82180ca2325eb8419806fdffa5c5a29722f138152b5fba"],
  [
    "fixtures/quoted-eight.expected.txt",
    "3ecb24a049ddce7754db65ed62e1e59f1e4495eab9e4c4ff7abc40ffac4e6887",
  ],
  ["fixtures/quoted-eight.txt", "03bd5742c093cfe8bfe870c126b07bd1f3a76ebbbe87ef356c4ea7b04085b02f"],
  [
    "fixtures/unquoted-eight.expected.txt",
    "3ecb24a049ddce7754db65ed62e1e59f1e4495eab9e4c4ff7abc40ffac4e6887",
  ],
  [
    "fixtures/unquoted-eight.txt",
    "0efad0b0d40b5a0f837069aef08838428a13509c2e568eac88c139d969791961",
  ],
] as const;
export const parserSha256 = "d706aad90a1ab3c26974c7001c8a1bd006258968a858be918f352fde126ab5e3";
export const ids = [
  "formatter_sfc_simple",
  "formatter_sfc_reuse",
  "formatter_script_large",
  "formatter_template_complex",
  "formatter_sfc_unquoted_old_valid",
  "formatter_sfc_quoted_control",
];
export const fixturePaths = [
  "crates/vize_glyph/benches/fixtures/formatter/simple-sfc.txt",
  "crates/vize_glyph/benches/fixtures/formatter/simple-sfc.txt",
  "crates/vize_glyph/benches/fixtures/formatter/large-script.txt",
  "crates/vize_glyph/benches/fixtures/formatter/complex-template.txt",
  "crates/vize_glyph/benches/fixtures/formatter/unquoted-eight.txt",
  "crates/vize_glyph/benches/fixtures/formatter/quoted-eight.txt",
];
export const orders = [
  ["base", "head"],
  ["head", "base"],
  ["base", "head"],
] as const;
export const features = "davinci_harness/instruction-counts";
export const example = "formatter_instructions";
export const buildArgs = [
  "bench",
  "--no-run",
  "--locked",
  "--profile",
  "release",
  "-p",
  "vize_glyph",
  "--features",
  features,
  "--bench",
  example,
  "--message-format=json-render-diagnostics",
] as const;
export const libcDispatch =
  "glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2";
export const guest = {
  PATH: "/usr/bin:/bin",
  LANG: "C",
  LC_ALL: "C",
  MIMALLOC_RESERVE_OS_MEMORY: "128MiB",
  MIMALLOC_PURGE_DELAY: "-1",
  MIMALLOC_VERBOSE: "1",
  GLIBC_TUNABLES: libcDispatch,
} as const;
export const overlays = [
  ["formatter_instructions.rs", "crates/vize_glyph/benches/formatter_instructions.rs"],
  [
    "fixtures/quoted-eight.expected.txt",
    "crates/vize_glyph/benches/fixtures/formatter/quoted-eight.expected.txt",
  ],
  ["fixtures/quoted-eight.txt", "crates/vize_glyph/benches/fixtures/formatter/quoted-eight.txt"],
  [
    "fixtures/unquoted-eight.expected.txt",
    "crates/vize_glyph/benches/fixtures/formatter/unquoted-eight.expected.txt",
  ],
  [
    "fixtures/unquoted-eight.txt",
    "crates/vize_glyph/benches/fixtures/formatter/unquoted-eight.txt",
  ],
] as const;
export const protocol = {
  schema: "vize.glyphUnquotedExistingHarness.v1",
  productScope:
    "Prospective L1 closing-tag observation: exact main9ace→67d seven-path production patch. The earlier47227269339 formatter comparison qualified5f4→d26 only; none of its measurements qualify this new source. Existing public windows, six fixtures, allocation return boundary and every numeric gate remain unchanged.",
  sources,
  patchSha256,
  locks,
  ownerFiles,
  parserSha256,
  ids,
  fixturePaths,
  orders,
  features,
  buildArgs,
  completeReturn:
    "Actual SFC FormatResult code and changed flag; string-only APIs report changed:null. All inspection/serialization/drop stays after the full public return window.",
  caseCount: 6,
  repeats: 3,
  namedInstructionWindows: 36,
  nativeAllocationPackets: 36,
  packetCount: 72,
  zeroTerminationDumps: 12,
  ownerZeroTerminationDumps: 6,
  preWindowProbeZeroTerminationDumps: 6,
  dumpAccounting:
    "47223948636 remains FAILED and base-only partial. Criterion0.8.2's unchanged default constructor probes gnuplot before windows, producing one additional distinct PID's exact-zero termination dump. Authenticate all eight raw files: six named owner parts1..6, owner zero part7, and one distinct zero child part1/range0-0 with actual stderr zero receipts before the backend warning and first window. The frozen parser, harness, windows, environment and all metric gates remain unchanged.",
  buildSourceDateEpoch: "1796331678",
  guest,
  rust: "1.100.0",
  node: "24.14.0",
  prospectiveHost: "blacksmith-16vcpu-ubuntu-2404; jobs8",
  expectedOutputs:
    "Each new input has its own frozen complete expected file derived from unchanged baseline owning attribute/layout rules; baseline must match independently before head; never infer equality of normalized inputs.",
  originalRows: "All four original fixture bytes, IDs and full public return windows retained.",
  overlay:
    "Exact identical existing bench replacement plus four new fixture files and declared authenticated provider symlink; no manifest/lock/runtime source modification",
  decision:
    "Complete source/output equality in all72 packets; each paired candidate calls/live/peak/Ir <= baseline; all3 Ir repeats exact per source. No tolerance, sample drop, min, mean, retry, or wall timing claim.",
  originalCheckHold: { run: 47186348304, ratio: 1.1037052238037106, notReplaced: true },
} as const;
export const originalFixtureHashes = [
  [
    "crates/vize_glyph/benches/fixtures/formatter/simple-sfc.txt",
    "c1fbc42956f36eb0b97fd6bc1389f8c5d3a9c5b9518639bcb9dabb8f9920334d",
  ],
  [
    "crates/vize_glyph/benches/fixtures/formatter/large-script.txt",
    "177e6c9adeeee234d5ac1bd7c0f445230e8fbf9564632930c093fb1da3d010a2",
  ],
  [
    "crates/vize_glyph/benches/fixtures/formatter/complex-template.txt",
    "4db8b7957e2c8e6f4405eeb8705e4bc140cb88e0f6c5f11e002dae662df70f41",
  ],
] as const;

// Prospective raw-custody resource bound only; not a performance/size acceptance budget.
export const retainedBenchMaximumBytes = 256 * 1024 * 1024;
