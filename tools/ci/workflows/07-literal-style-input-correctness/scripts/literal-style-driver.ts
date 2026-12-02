import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fixtures, orderedRules } from "./literal-style-inputs.ts";
import { expectedCapture } from "./literal-style-expectations.ts";
import { metadataCounts, validateMetadata, verifyCreusot } from "./literal-style-creusot.ts";
import { withFinalSource } from "./literal-style-final-source.ts";
import {
  array,
  boolean,
  decode,
  integer,
  json,
  keys,
  object,
  parse,
  readJson,
  remainingWorkMs,
  run,
  sha,
  string,
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import {
  locks,
  nodeVersion,
  pins,
  productionSource,
  productionTree,
} from "./literal-style-pins.ts";
import {
  archives,
  install,
  parseRules,
  referenceRows,
  verifyInstallation,
} from "./literal-style-reference.ts";

const frozenPath = "crates/vize_atelier_sfc/tests/preprocessor_products/reference";
const allowed = [
  "crates/vize_atelier_sfc/tests/preprocessor_products/",
  "tools/ci/workflows/07-literal-style-input-correctness/",
];
const allowedFiles = new Set([
  "crates/vize_atelier_sfc/tests/preprocessor_reference_capture.rs",
  ".github/workflows/07-literal-style-input-correctness.yml",
  ".github/workflows/README.md",
  "docs/davinci/decisions/2026-12-03-literal-style-frontend-reference.md",
]);
function verifyLocks(source: string): void {
  for (const [name, expected] of Object.entries(locks))
    assert.equal(sha(readFileSync(join(source, name))), expected, `${name} exact audited lock`);
}
function sourceGuard(source: string, artifacts: string): Json {
  const expectedSha = process.env.VIZE_LITERAL_SOURCE_SHA;
  const expectedTree = process.env.VIZE_LITERAL_SOURCE_TREE;
  const expectedDriver = process.env.VIZE_LITERAL_DRIVER_SHA;
  if (
    expectedSha === undefined ||
    expectedTree === undefined ||
    !/^[a-f0-9]{40}$/.test(expectedSha) ||
    !/^[a-f0-9]{40}$/.test(expectedTree)
  )
    throw new Error("Exact reviewed source SHA/tree required");
  if (
    expectedDriver === undefined ||
    !/^[a-f0-9]{40}$/.test(expectedDriver) ||
    process.env.GITHUB_WORKFLOW_SHA !== expectedDriver
  )
    throw new Error("Exact reviewed workflow driver SHA required");
  const state = decode(
    run("git", ["rev-parse", "HEAD", "HEAD^{tree}"], source, artifacts, "source-tree"),
  )
    .trim()
    .split("\n");
  assert.deepEqual(state, [expectedSha, expectedTree], "reviewed source and tree");
  assert.equal(
    decode(run("git", ["status", "--porcelain"], source, artifacts, "initial-status")),
    "",
    "initial complete checkout status",
  );
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", productionSource],
    source,
    artifacts,
    "fetch-production-source",
  );
  const changes = decode(
    run(
      "git",
      ["diff", "--name-only", productionSource, "HEAD"],
      source,
      artifacts,
      "observer-only-diff",
    ),
  )
    .trim()
    .split("\n")
    .filter(Boolean);
  for (const name of changes)
    if (!allowedFiles.has(name) && !allowed.some((prefix) => name.startsWith(prefix)))
      throw new Error(`Owning production source changed: ${name}`);
  const inverse = run(
    "git",
    ["diff", "--binary", "--full-index", "--diff-algorithm=myers", "HEAD", productionSource],
    source,
    artifacts,
    "full-inverse",
  );
  const inverseEnvironment = { ...process.env, GIT_INDEX_FILE: join(artifacts, "inverse.index") };
  run("git", ["read-tree", "HEAD"], source, artifacts, "inverse-read-tree", inverseEnvironment);
  run(
    "git",
    ["apply", "--cached", "--binary", join(artifacts, "full-inverse.stdout.bin")],
    source,
    artifacts,
    "inverse-apply",
    inverseEnvironment,
  );
  assert.equal(
    decode(
      run("git", ["write-tree"], source, artifacts, "inverse-tree", inverseEnvironment),
    ).trim(),
    productionTree,
    "full inverse restores exact production source tree",
  );
  verifyLocks(source);
  return json({
    sourceCommit: expectedSha,
    sourceTree: expectedTree,
    driverCommit: expectedDriver,
    productionSource,
    changes,
    inversePatchSha256: sha(inverse),
  });
}
function range(value: unknown, label: string): Json {
  const pair = array(value, label);
  if (pair.length !== 2) throw new Error(`${label}: range must have two entries`);
  const [start, end] = pair;
  const first = integer(start, `${label} start`);
  const last = integer(end, `${label} end`);
  if (last < first) throw new Error(`${label}: reversed range`);
  return [first, last];
}
function sourceMap(value: unknown): Json {
  if (value === null) return null;
  const raw = string(value, "raw source map");
  const map = keys(
    parse(Buffer.from(raw)),
    ["version", "file", "sources", "sourcesContent", "names", "mappings"],
    "complete source map",
  );
  if (map.version !== 3) throw new Error("Incorrect source map version");
  for (const field of ["file", "mappings"]) string(map[field], `source map ${field}`);
  for (const field of ["sources", "sourcesContent", "names"])
    for (const child of array(map[field], `source map ${field}`))
      string(child, `source map ${field} member`);
  return json(map);
}
function snapshot(value: unknown): Json {
  const row = keys(value, ["code", "links", "sourceMap"], "snapshot");
  string(row.code, "complete output code");
  const links = array(row.links, "complete links").map((value) => {
    const link = keys(value, ["generated", "authored", "name", "segment"], "link");
    if (link.name !== null) string(link.name, "link name");
    boolean(link.segment, "link segment");
    return {
      generated: range(link.generated, "generated range"),
      authored: range(link.authored, "authored range"),
      name: link.name,
      segment: link.segment,
    };
  });
  return json({ code: row.code, links, sourceMap: sourceMap(row.sourceMap) });
}
export function validateCapture(value: unknown): Json {
  const capture = keys(value, ["schema", "rows"], "capture");
  if (capture.schema !== "vize-literal-style-capture-v1") throw new Error("Unknown capture schema");
  const rows = array(capture.rows, "capture rows").map((value) => {
    const row = keys(value, ["id", "language", "source", "result"], "captured row");
    for (const field of ["id", "language", "source"]) string(row[field], `row ${field}`);
    const result = object(row.result, "result");
    if (result.kind === "refusal") {
      keys(result, ["kind", "issue"], "refusal result");
      const issue = keys(result.issue, ["code", "span"], "complete refusal");
      string(issue.code, "refusal code");
      if (issue.span !== null) range(issue.span, "refusal span");
      return json(row);
    }
    if (result.kind !== "output") throw new Error("Unknown output/refusal kind");
    keys(
      result,
      [
        "kind",
        "block",
        "rules",
        "classes",
        "plain",
        "mapped",
        "scoped",
        "scopedMapped",
        "trimmed",
        "trimmedMapped",
        "diagnostics",
        "fallbackCount",
      ],
      "complete output",
    );
    string(result.block, "original block");
    for (const value of array(result.rules, "complete rules")) {
      const rule = keys(value, ["selector", "selectorSpan", "group", "declarations"], "rule");
      string(rule.selector, "rule selector");
      range(rule.selectorSpan, "selector range");
      integer(rule.group, "rule group");
      for (const value of array(rule.declarations, "complete declarations")) {
        const property = keys(value, ["name", "value", "nameSpan", "valueSpan"], "property");
        string(property.name, "property name");
        string(property.value, "property value");
        range(property.nameSpan, "property name range");
        range(property.valueSpan, "property value range");
      }
    }
    const classes = keys(result.classes, ["names", "complete"], "authored classes");
    for (const name of array(classes.names, "class names")) string(name, "class name");
    boolean(classes.complete, "class completeness");
    array(result.diagnostics, "complete diagnostics");
    integer(result.fallbackCount, "fallback count");
    return json({
      ...row,
      result: {
        ...result,
        plain: snapshot(result.plain),
        mapped: snapshot(result.mapped),
        scoped: snapshot(result.scoped),
        scopedMapped: snapshot(result.scopedMapped),
        trimmed: snapshot(result.trimmed),
        trimmedMapped: snapshot(result.trimmedMapped),
      },
    });
  });
  return json({ schema: capture.schema, rows });
}
export function compareCapture(value: unknown, expected: Json): Json {
  const actual = validateCapture(value);
  assert.deepEqual(actual, expected, "all complete native outputs/refusals/maps/properties");
  return actual;
}
export function testSummary(bytes: Buffer, passed: number, ignored: number, label: string): void {
  const output = decode(bytes);
  const summaries = [
    ...output.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;/gm,
    ),
  ];
  assert.equal(
    output.split("\n").filter((line) => line.startsWith("test result:")).length,
    summaries.length,
    `${label} malformed or unsuccessful summary`,
  );
  if (label === "neutral-doc") {
    assert.equal(passed, 1);
    assert.equal(ignored, 0);
    // Rust 1.100 emits the empty merged-runnable group before this separately
    // compiled failure test. Both filtered totals belong to the pinned source.
    assert.deepEqual(
      summaries.map((summary) => summary.slice(1, 6).map(Number)),
      [
        [0, 0, 0, 0, 1],
        [1, 0, 0, 0, 86],
      ],
      "exact merged and compile-fail Rustdoc groups",
    );
    assert.deepEqual(output.match(/^running \d+ tests?$/gm), ["running 0 tests", "running 1 test"]);
    assert.deepEqual(
      output
        .split("\n")
        .filter((line) => line.startsWith("test ") && !line.startsWith("test result:")),
      [
        "test davinci/vize_l2/src/style/end_scoped.rs - style::end_scoped::EndScopedRuleProgram (line 10) - compile fail ... ok",
      ],
      "only the exact named compile-fail test ran",
    );
    return;
  }
  if (summaries.length !== 1)
    throw new Error(`${label}: exactly one complete test summary required`);
  const summary = summaries.at(0);
  if (summary === undefined) throw new Error(`${label}: missing summary`);
  assert.equal(Number(summary.at(1)), passed, `${label} passed count`);
  assert.equal(Number(summary.at(2)), 0, `${label} failed count`);
  assert.equal(Number(summary.at(3)), ignored, `${label} ignored count`);
  assert.equal(Number(summary.at(4)), 0, `${label} measured count`);
  assert.equal(Number(summary.at(5)), 0, `${label} filtered count`);
}
export function preserveNativeCapture(capturePath: string, artifacts: string): void {
  if (!existsSync(capturePath)) {
    writeJson(join(artifacts, "native-capture.file.json"), {
      exists: false,
      producerStatusFile: "native-capture.status.json",
    });
    return;
  }
  const bytes = readFileSync(capturePath);
  writeFileSync(join(artifacts, "native-capture.bin"), bytes);
  writeJson(join(artifacts, "native-capture.file.json"), {
    exists: true,
    producerStatusFile: "native-capture.status.json",
    bytes: bytes.length,
    sha256: sha(bytes),
  });
}
async function main(): Promise<void> {
  assert.equal(process.version, nodeVersion, "actual owner Node");
  const [mode, sourceArg, artifactArg] = process.argv.slice(2);
  if (
    (mode !== "references" && mode !== "correctness") ||
    sourceArg === undefined ||
    artifactArg === undefined
  )
    throw new Error("Expected references|correctness, source checkout and artifact directory");
  const source = resolve(sourceArg);
  const artifacts = resolve(artifactArg);
  mkdirSync(artifacts, { recursive: true });
  if (mode === "correctness" && process.env.VIZE_LITERAL_WORK_DEADLINE_MS === undefined)
    throw new Error("Workflow absolute work deadline required");
  writeJson(join(artifacts, "work-started.json"), {
    startedAt: Date.now(),
    remainingWorkMs: remainingWorkMs(),
    hardJobMinutes: 60,
    minimumPackagingMinutes: 9,
  });
  const work = () => execute(mode, source, artifacts);
  const result =
    mode === "correctness"
      ? await withFinalSource(work, source, artifacts, {
          sourceSha: process.env.VIZE_LITERAL_SOURCE_SHA ?? "",
          sourceTree: process.env.VIZE_LITERAL_SOURCE_TREE ?? "",
        })
      : await work();
  writeJson(
    join(artifacts, mode === "correctness" ? "result.json" : "reference-result.json"),
    result,
  );
}
async function execute(
  mode: "references" | "correctness",
  source: string,
  artifacts: string,
): Promise<Json> {
  const sourceState = mode === "correctness" ? sourceGuard(source, artifacts) : null;
  const frozen = join(source, frozenPath);
  const bundleBytes = readFileSync(join(frozen, "bundle.json"));
  writeFileSync(join(artifacts, "frozen-bundle.bin"), bundleBytes);
  assert.equal(
    sha(bundleBytes),
    readFileSync(join(frozen, "bundle.sha256"), "utf8").trim(),
    "frozen independent bundle digest",
  );
  const bundle = keys(
    parse(bundleBytes),
    [
      "schema",
      "nodeVersion",
      "pins",
      "packageLockSha256",
      "archiveProof",
      "referenceRows",
      "expectedCapture",
    ],
    "reference bundle",
  );
  assert.equal(bundle.schema, "vize-literal-style-reference-bundle-v1");
  assert.equal(bundle.nodeVersion, nodeVersion);
  assert.deepEqual(json(bundle.pins), pins);
  const references = join(artifacts, "references");
  mkdirSync(references, { recursive: true });
  for (const name of ["package.json", "package-lock.json"])
    cpSync(join(frozen, name), join(references, name));
  assert.equal(
    sha(readFileSync(join(references, "package-lock.json"))),
    string(bundle.packageLockSha256, "frozen closure digest"),
  );
  const proof = await archives(join(artifacts, "archives"));
  assert.deepEqual(proof, json(bundle.archiveProof), "complete actual archive proof");
  const npmVersion = decode(
    run(join(dirname(process.execPath), "npm"), ["--version"], references, artifacts, "npm-owner"),
  ).trim();
  assert.equal(npmVersion, "11.9.0", "actual owner npm");
  install(references, artifacts);
  const require = verifyInstallation(references);
  const parser: unknown = require("postcss");
  const codec: unknown = require("@jridgewell/sourcemap-codec");
  const independent = referenceRows(references, artifacts);
  assert.equal(independent.length, 9);
  assert.deepEqual(
    independent,
    json(bundle.referenceRows),
    "every complete frozen provider result",
  );
  assert.deepEqual(
    json(bundle.expectedCapture),
    expectedCapture(codec),
    "independent full native expected contract",
  );
  assert.deepEqual(
    readJson(join(frozen, "inputs.json")),
    fixtures.map((input) => ({ id: input.id, language: input.language, source: input.source })),
    "complete frozen original inputs",
  );
  const guardBytes = run(
    process.execPath,
    [
      "--test",
      "--test-reporter=tap",
      join(dirname(fileURLToPath(import.meta.url)), "literal-style-driver.test.ts"),
    ],
    source,
    artifacts,
    "driver-guards",
    { ...process.env, VIZE_LITERAL_SOURCE_ROOT: source, VIZE_LITERAL_ARTIFACT_ROOT: artifacts },
  );
  const guardText = decode(guardBytes);
  if (
    !/^# tests 9$/m.test(guardText) ||
    !/^# pass 9$/m.test(guardText) ||
    !/^# fail 0$/m.test(guardText) ||
    !/^# skipped 0$/m.test(guardText)
  )
    throw new Error("Exact driver guard test counts required");
  if (mode === "references") {
    return json({
      schema: "vize-literal-style-reference-replay-v1",
      bundleSha256: sha(bundleBytes),
      providerRows: 9,
      nativeExpectedRows: 46,
      nativeExecuted: false,
    });
  }
  const capturePath = join(artifacts, "native-capture.raw.json");
  const environment = {
    ...process.env,
    VIZE_LITERAL_STYLE_CAPTURE: capturePath,
    CARGO_TARGET_DIR: join(artifacts, "target"),
  };
  const standard = verifyCreusot(source, artifacts);
  const lockedContexts: Json[] = [];
  for (const [name, expectedCount] of Object.entries(metadataCounts)) {
    const manifest = name.replace(/Cargo\.lock$/, "Cargo.toml");
    const label = manifest.replaceAll("/", "-");
    const contextArgs =
      name === "tests/formal/creusot/Cargo.lock"
        ? ["--config", "patch.crates-io.creusot-std.path=" + JSON.stringify(standard)]
        : [];
    const bytes = run(
      "cargo",
      [
        ...contextArgs,
        "metadata",
        "--locked",
        "--format-version",
        "1",
        "--manifest-path",
        manifest,
      ],
      source,
      artifacts,
      `metadata-${label}`,
      environment,
    );
    lockedContexts.push(
      json({
        lock: name,
        metadata: validateMetadata(
          parse(bytes),
          expectedCount,
          name === "tests/formal/creusot/Cargo.lock" ? standard : undefined,
        ),
      }),
    );
  }
  verifyLocks(source);
  const prefix = ["test", "--locked", "--profile", "ci-opt"];
  for (const [label, args, passed, ignored] of [
    [
      "preprocessor-contracts",
      [
        "-p",
        "vize_atelier_sfc",
        "--features",
        "original-preprocessor-products,original-scss-products",
        "--test",
        "preprocessor_products",
      ],
      8,
      0,
    ],
    [
      "existing-scss",
      [
        "-p",
        "vize_atelier_sfc",
        "--features",
        "original-preprocessor-products,original-scss-products",
        "--test",
        "scss_products",
      ],
      2,
      3,
    ],
    [
      "native-capture",
      [
        "-p",
        "vize_atelier_sfc",
        "--features",
        "original-preprocessor-products",
        "--test",
        "preprocessor_reference_capture",
      ],
      1,
      0,
    ],
    [
      "neutral-contracts",
      [
        "-p",
        "vize_l2",
        "--features",
        "end-scoped-rule-program",
        "--test",
        "end_scoped_rule_program",
      ],
      2,
      0,
    ],
    [
      "neutral-doc",
      ["-p", "vize_l2", "--features", "end-scoped-rule-program", "--doc", "EndScopedRuleProgram"],
      1,
      0,
    ],
  ] as const) {
    let bytes: Buffer;
    try {
      bytes = run("cargo", [...prefix, ...args], source, artifacts, label, environment);
    } finally {
      if (label === "native-capture") preserveNativeCapture(capturePath, artifacts);
    }
    testSummary(bytes, passed, ignored, label);
  }
  const captureBytes = readFileSync(capturePath);
  const actual = compareCapture(parse(captureBytes), json(bundle.expectedCapture));
  const capturedRows = array(object(actual, "validated capture").rows, "validated rows");
  let positive = 0;
  for (const value of capturedRows) {
    const result = object(object(value, "validated row").result, "validated result");
    if (result.kind !== "output") continue;
    positive += 1;
    const css = string(object(result.plain, "plain output").code, "plain CSS");
    assert.deepEqual(
      parseRules(parser, css),
      orderedRules,
      "full native/provider CSS semantic contract",
    );
  }
  assert.equal(positive, 9);
  assert.equal(capturedRows.length - positive, 37);
  return json({
    schema: "vize-literal-style-correctness-v1",
    source: sourceState,
    bundleSha256: sha(bundleBytes),
    pins: json(pins),
    lockfileSha256: json(locks),
    lockedContexts,
    providerRows: 9,
    nativeOutputRows: positive,
    nativeRefusalRows: 37,
    ruleRuns: 36,
    properties: 36,
    links: 108,
    mappedOutputs: 27,
    scopedOutputs: 9,
    trimmedScopedOutputs: 9,
    ordinaryTestPasses: 13,
    compileFailPasses: 1,
    existingIgnored: 3,
    driverGuardPasses: 9,
    finalSourceStateFile: "final-source-state.json",
    fallbackCount: 0,
    performanceQualified: false,
    defaultChanged: false,
  });
}
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
