// Prospective correctness/reference protocol. This file performs no execution.
type Dialect = "scss" | "sass" | "less" | "stylus";
type HexDigest = string;
type ProviderPin = Readonly<{
  dialect: Dialect;
  package: "sass" | "less" | "stylus";
  version: string;
  tarball: `https://registry.npmjs.org/${string}`;
  integrity: `sha512-${string}`;
  syntax: "scss" | "indented" | "less" | "stylus";
}>;

export type OriginalLink = Readonly<{
  generated: readonly [number, number];
  authored: readonly [number, number];
  generatedText: string;
  authoredText: string;
}>;

export type OrderedRule = Readonly<{
  selector: string;
  declarations: readonly Readonly<{ property: string; value: string; important: boolean }>[];
}>;

export type ReferenceRow = Readonly<{
  id: string;
  dialect: Dialect;
  languageSpelling: string;
  originalSource: string;
  originalSourceSha256: HexDigest;
  originalBlock: string;
  originalBlockSha256: HexDigest;
  provider: ProviderPin;
  providerCss: string;
  providerCssSha256: HexDigest;
  providerWarnings: readonly string[];
  providerErrors: readonly string[];
  providerOrderedRules: readonly OrderedRule[];
  nativeCss: string;
  nativeScopedCss: string;
  nativeTrimmedScopedCss: string;
  nativeOrderedRules: readonly OrderedRule[];
  nativeLinks: readonly OriginalLink[];
  nativeSourceMap: Readonly<{
    version: 3;
    file: string;
    sources: readonly string[];
    sourcesContent: readonly string[];
    names: readonly string[];
    mappings: string;
  }>;
  nativeClassNames: readonly string[];
  nativeClassesComplete: true;
  nativeRefusals: readonly [];
  fallbackCount: 0;
}>;

export type LiteralStyleReferenceReport = Readonly<{
  schema: "vize-literal-style-reference-v1";
  sourceCommit: string;
  sourceTree: string;
  protocolSha256: HexDigest;
  referenceBundleSha256: HexDigest;
  nodeVersion: string;
  rustVersion: string;
  cargoProfile: "ci-opt";
  rows: readonly ReferenceRow[];
  testCounts: Readonly<{
    existingScssPassed: 2;
    existingScssIgnored: 3;
    newPreprocessorPassed: 5;
    newNeutralContractPassed: 2;
    immutableStorageCompileFailPassed: 1;
  }>;
}>;

export const literalStyleReferenceProtocol = {
  schema: "vize-literal-style-reference-protocol-v1",
  kind: "correctness-reference",
  sourceCommit: "1103bcc1380beb77c2cd81fd94d069addf876db1",
  sourceTree: "adf42671fa25558cf0104fb17015809bbdfd9edc",
  baseCommit: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
  baseTree: "f3acb5eab85933160eafb049f044261ac3e4e519",
  inversePatchSha256: "2ddf271c3b64b82b8512b471bbcdd6a8255eda1aa6c6261b70fdba27f5e714d3",
  providerPins: [
    {
      dialect: "scss",
      package: "sass",
      version: "1.108.1",
      tarball: "https://registry.npmjs.org/sass/-/sass-1.108.1.tgz",
      integrity:
        "sha512-sIYgSvOPeD9wABwDS/ofNjHASSck+7h3jLkk7wG1NPFL3XeS6vOQjBlAFSmRV09kZr1yt/Tuayt6kKtBbLjHNQ==",
      syntax: "scss",
    },
    {
      dialect: "sass",
      package: "sass",
      version: "1.108.1",
      tarball: "https://registry.npmjs.org/sass/-/sass-1.108.1.tgz",
      integrity:
        "sha512-sIYgSvOPeD9wABwDS/ofNjHASSck+7h3jLkk7wG1NPFL3XeS6vOQjBlAFSmRV09kZr1yt/Tuayt6kKtBbLjHNQ==",
      syntax: "indented",
    },
    {
      dialect: "less",
      package: "less",
      version: "4.2.0",
      tarball: "https://registry.npmjs.org/less/-/less-4.2.0.tgz",
      integrity:
        "sha512-P3b3HJDBtSzsXUl0im2L7gTO5Ubg8mEN6G8qoTS77iXxXX4Hvu4Qj540PZDvQ8V6DmX6iXo98k7Md0Cm1PrLaA==",
      syntax: "less",
    },
    {
      dialect: "stylus",
      package: "stylus",
      version: "0.64.0",
      tarball: "https://registry.npmjs.org/stylus/-/stylus-0.64.0.tgz",
      integrity:
        "sha512-ZIdT8eUv8tegmqy1tTIdJv9We2DumkNZFdCF5mz/Kpq3OcTaxSuCAYZge6HKK2CmNC02G1eJig2RV7XTw5hQrA==",
      syntax: "stylus",
    },
  ] satisfies readonly ProviderPin[],
  cssParserPin: {
    package: "postcss",
    version: "8.5.6",
    tarball: "https://registry.npmjs.org/postcss/-/postcss-8.5.6.tgz",
    integrity:
      "sha512-3Ybi1tAuwAP9s0r1UQ2J4n5Y0G05bJkpUIO0/bI9MhwmD70S5aTWbXGBwxHrelT+XM1k6dM0pk+SwNkpTRN7Pg==",
  },
  positiveLanguageSpellings: [
    "scss",
    "SCSS",
    "sass",
    "Sass",
    "less",
    "LESS",
    "stylus",
    "styl",
    "STYL",
  ],
  minimumAndMaximumCounts: {
    rows: 9,
    dialects: { scss: 2, sass: 2, less: 2, stylus: 3 },
    ruleRuns: 36,
    properties: 36,
    originalLinks: 108,
    sourceMaps: 9,
    scopedOutputs: 9,
    trimmedScopedOutputs: 9,
    fallbacks: 0,
    exactValueRefusalRows: 4,
    evaluationOrderCommentRefusalRows: 20,
    exactIndentationRefusalRows: 4,
    incompleteRefusalRows: 4,
    interpolationRefusalRows: 4,
    cssLanguageRefusalRows: 1,
    neutralAcceptedSelectorRows: 5,
    neutralRejectedSelectorRows: 10,
    neutralRejectedProvenanceRows: 3,
  },
  lockfileSha256: {
    "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
    "crates/vize_incremental/providers/graph/Cargo.lock":
      "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
    "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
    "tests/formal/creusot/Cargo.lock":
      "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
  },
} as const;
