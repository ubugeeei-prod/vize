import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateMetadata, verifyCreusot } from "./literal-style-creusot.ts";
import { withFinalSource } from "./literal-style-final-source.ts";
import { runWithRetainedCapture } from "./capture-retention.ts";
import {
  array,
  decode,
  json,
  keys,
  object,
  parse,
  run,
  sha,
  string,
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import {
  bundleSha256,
  captureArgs,
  checkpointArgs,
  checkpointTests,
  dataPrefix,
  docArgs,
  docNames,
  inputsSha256,
  metadataCounts,
  nodeVersion,
  planned,
  project,
  requestArgs,
  requestTests,
  runtimeArgs,
  runtimeTests,
} from "./protocol.ts";
import { cases } from "./inputs.ts";
import { locks } from "./literal-style-pins.ts";
import { frozenObserverReplay, helperGuard, sourceGuard, verifyLocks } from "./source-guard.ts";
import { registryContext } from "./registry-context.ts";
import { hostedReference } from "./reference-contract.ts";
import { assertStderrBytes, compareNative } from "./native-comparison.ts";
import { assertDocSourceNames, docSummary, selectedSummary } from "./runtime-summary.ts";

type FinalContext = {
  readonly sourceSha: string;
  readonly sourceTree: string;
  expectedLocks: Readonly<Record<string, string>>;
};

async function execute(source: string, artifacts: string, final: FinalContext): Promise<Json> {
  const guard = sourceGuard(source, artifacts);
  // Final-source retention holds the run to the locks of the selected contract.
  final.expectedLocks = guard.locks;
  const frozen = guard.contract === frozenObserverReplay;
  const sourceState = guard.evidence;
  const helpers = helperGuard(source, artifacts);
  const docSource = readFileSync(join(source, "crates/vize/src/upstream_style.rs"));
  writeFileSync(join(artifacts, "public-doc-source.bin"), docSource);
  assertDocSourceNames(docSource, docNames);
  const bundleRaw = readFileSync(join(source, dataPrefix, "bundle.json"));
  const inputRaw = readFileSync(join(source, dataPrefix, "inputs.json"));
  writeFileSync(join(artifacts, "frozen-bundle.bin"), bundleRaw);
  writeFileSync(join(artifacts, "frozen-inputs.bin"), inputRaw);
  assert.equal(sha(bundleRaw), bundleSha256);
  assert.equal(sha(inputRaw), inputsSha256);
  const bundle = object(parse(bundleRaw), "whole frozen independent reference");
  assert.equal(bundle.schema, "vize-independent-upstream-result-reference-v1");
  assert.deepEqual(
    [bundle.referenceCases, bundle.compiledCases, bundle.domainErrorCases],
    [36, 32, 4],
  );
  assert.equal(bundle.producerExecuted, false);
  assert.equal(bundle.rustBuild, false);
  assert.equal(
    bundle.firstB13Sha256Unchanged,
    "b13b54fc155ec21ca723a314f831a865dd4394f39770bdce163795c753e4f94b",
  );
  const input = cases(parse(inputRaw));
  const rows = array(bundle.rows, "all frozen reference rows");
  assert.equal(rows.length, 36);
  const folder = dirname(fileURLToPath(import.meta.url));
  const providerControls = decode(
    run(
      process.execPath,
      [
        "--test",
        "--test-reporter=tap",
        join(source, "crates/vize/src/upstream_style/provider.test.ts"),
      ],
      source,
      artifacts,
      "provider-node-controls",
      { ...process.env, VIZE_UPSTREAM_ENTRY_CONTROLS: join(artifacts, "entry-controls") },
      { childTimeoutMs: 30000 },
    ),
  );
  for (const line of ["# tests 5", "# pass 5", "# fail 0", "# skipped 0"])
    assert(providerControls.split("\n").includes(line));
  const guards = decode(
    run(
      process.execPath,
      [
        "--test",
        "--test-reporter=tap",
        join(folder, "protocol.test.ts"),
        join(folder, "controller-retention.test.ts"),
        join(folder, "final-source.test.ts"),
        join(folder, "io.test.ts"),
      ],
      source,
      artifacts,
      "controller-controls",
      {
        ...process.env,
        VIZE_UPSTREAM_PROTOCOL_SOURCE: source,
        VIZE_UPSTREAM_FINAL_CONTROLS: join(artifacts, "final-controls"),
      },
      { childTimeoutMs: 30000 },
    ),
  );
  for (const line of ["# tests 22", "# pass 22", "# fail 0", "# skipped 0"])
    assert(guards.split("\n").includes(line));
  const ownerControls = decode(
    run(
      process.execPath,
      ["--test", "--test-reporter=tap", join(folder, "process-owner.test.ts")],
      source,
      artifacts,
      "process-owner-controls",
      { ...process.env, VIZE_UPSTREAM_OWNER_CONTROLS: join(artifacts, "owner-controls") },
      { childTimeoutMs: 30000 },
    ),
  );
  for (const line of ["# tests 6", "# pass 6", "# fail 0", "# skipped 0"])
    assert(ownerControls.split("\n").includes(line));
  const standard = verifyCreusot(source, artifacts);
  const env = {
    ...process.env,
    CARGO_TARGET_DIR: join(artifacts, "target"),
    TMPDIR: join(artifacts, "temporary"),
    VIZE_UPSTREAM_NODE: process.execPath,
  };
  mkdirSync(env.TMPDIR, { recursive: true });
  const graphs: Json[] = [];
  for (const [lock, pinned] of Object.entries(metadataCounts)) {
    const manifest = lock.replace(/Cargo\.lock$/, "Cargo.toml");
    const patch =
      lock === "tests/formal/creusot/Cargo.lock"
        ? ["--config", "patch.crates-io.creusot-std.path=" + JSON.stringify(standard)]
        : [];
    const raw = run(
      "cargo",
      [...patch, "metadata", "--locked", "--format-version", "1", "--manifest-path", manifest],
      source,
      artifacts,
      "metadata-" + manifest.replaceAll("/", "-"),
      env,
    );
    const metadata = parse(raw);
    // A pinned count belongs to the pinned lock bytes. A current source with
    // its own lock bytes is held to its observed, internally complete graph.
    const pinnedBytes = guard.locks[lock] === locks[lock as keyof typeof locks];
    if (frozen) assert(pinnedBytes, "frozen contract keeps every pinned lock");
    const count = pinnedBytes
      ? pinned
      : array(object(metadata, "full locked metadata").packages, "complete packages").length;
    graphs.push({
      lock,
      lockSha256: guard.locks[lock] ?? null,
      pinnedCount: pinnedBytes,
      metadata: validateMetadata(metadata, count, patch.length === 0 ? undefined : standard),
    });
  }
  verifyLocks(source, guard.locks);
  const installation = await registryContext(source, artifacts, bundle);
  const domainControls = decode(
    run(
      process.execPath,
      [
        "--test",
        "--test-reporter=tap",
        join(source, "crates/vize/src/upstream_style/provider-domain.test.ts"),
      ],
      source,
      artifacts,
      "provider-domain-controls",
      {
        ...process.env,
        VIZE_UPSTREAM_DOMAIN_INSTALLATION: installation,
        VIZE_UPSTREAM_DOMAIN_CONTROLS: join(artifacts, "domain-controls"),
      },
      { childTimeoutMs: 30000 },
    ),
  );
  for (const line of ["# tests 6", "# pass 6", "# fail 0", "# skipped 0"])
    assert(domainControls.split("\n").includes(line));
  assert(
    !existsSync(project),
    "one fresh controlled project; no cleanup or overwrite of old evidence",
  );
  mkdirSync(project, { recursive: true });
  symlinkSync(join(installation, "node_modules"), join(project, "node_modules"), "dir");
  for (const row of input) {
    const directory = join(project, row.id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, row.fileName), row.source);
    for (const [name, body] of Object.entries(row.dependencies))
      writeFileSync(join(directory, name), body);
  }
  const context = {
    installation: realpathSync(installation),
    physicalProject: realpathSync(project),
  };
  const references: Json[] = [];
  const providers: Json[] = [];
  for (const [index, row] of input.entries()) {
    const raw = run(
      process.execPath,
      [
        join(folder, "reference-worker.ts"),
        join(source, dataPrefix, "inputs.json"),
        installation,
        project,
        row.id,
      ],
      source,
      artifacts,
      "reference-" + row.id,
      env,
      { childTimeoutMs: 15000 },
    );
    const response = keys(parse(raw), ["provider", "row"], "whole independent runtime response");
    const expected = hostedReference(rows[index], row, context);
    assert.deepEqual(response.row, expected, "full frozen-to-hosted independent output");
    const provider = keys(
      response.provider,
      ["package", "resolvedEntry", "reportedVersion"],
      "actual independent provider identity",
    );
    assert.equal(
      provider.package,
      row.language === "scss" || row.language === "sass" ? "sass" : row.language,
    );
    assert(
      string(provider.resolvedEntry, "actual module entry").startsWith(
        context.installation + "/node_modules/",
      ),
    );
    const expectedRow = object(expected, "whole expected independent row");
    const stderr = readFileSync(join(artifacts, "reference-" + row.id + ".stderr.bin"));
    if (expectedRow.kind === "compiled") assert.equal(stderr.length, 0);
    else {
      const error = object(expectedRow.error, "full independent domain diagnostic");
      assertStderrBytes(
        stderr,
        string(error.text, "native error") +
          "\n" +
          (error.stack === null ? "" : string(error.stack, "whole stack") + "\n") +
          string(error.rawInspection, "full native inspection") +
          "\n",
      );
    }
    references.push(json(response.row));
    providers.push(json(provider));
  }
  writeJson(join(artifacts, "hosted-independent-reference.json"), {
    context,
    references,
    providers,
    frozenBundleSha256: bundleSha256,
  });
  run(
    "cargo",
    [
      "clippy",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize",
      "--lib",
      "--example",
      "upstream_style_capture",
      "--features",
      "original-upstream-styles",
      "--no-deps",
      "--",
      "-D",
      "warnings",
    ],
    source,
    artifacts,
    "product-clippy",
    env,
  );
  const requests = selectedSummary(
    run("cargo", requestArgs, source, artifacts, "original-request-tests", env),
    requestTests,
  );
  const runtime = selectedSummary(
    run("cargo", runtimeArgs, source, artifacts, "runtime-tests", env),
    runtimeTests,
  );
  const checkpoint = selectedSummary(
    run("cargo", checkpointArgs, source, artifacts, "checkpoint-tests", env),
    checkpointTests,
  );
  const docRaw = run("cargo", docArgs, source, artifacts, "public-doc-tests", env);
  const capture = join(artifacts, "native-capture.json");
  const nativeRaw = runWithRetainedCapture(
    () => {
      run(
        "cargo",
        [
          ...captureArgs,
          "--",
          join(source, dataPrefix, "inputs.json"),
          project,
          capture,
          process.execPath,
        ],
        source,
        artifacts,
        "native-capture",
        env,
        { childTimeoutMs: 600000 },
      );
    },
    capture,
    artifacts,
  );
  const comparison = compareNative(parse(nativeRaw), input, references, providers);
  const docs = docSummary(docRaw, docNames);
  return {
    schema: "vize-upstream-style-result-correctness-v1",
    sourceContract: guard.contract,
    source: sourceState,
    helpers,
    frozenBundleSha256: bundleSha256,
    graphs,
    referenceRows: 36,
    requests,
    runtime,
    checkpoint,
    docs,
    comparison,
    pureProviderNodeControls: 5,
    controllerControls: 22,
    processOwnerControls: 6,
    providerDomainControls: 6,
    planned: json(planned),
    finalSourceStateFile: "final-source-state.json",
    firstB13Unchanged: true,
    universalDescendantClaim: false,
    separateRepositoryCiStillRequired: true,
    namedRustdocOutcomesOnly: true,
    rustJsonDiagnosticCodesOrPrimaryRangesQualified: false,
    defaultActivation: false,
    performanceQualified: false,
    allProductInputGatesComplete: false,
  };
}
async function main(): Promise<void> {
  assert.equal(process.version, nodeVersion);
  const [sourceArg, artifactArg] = process.argv.slice(2);
  assert(
    sourceArg !== undefined &&
      artifactArg !== undefined &&
      process.env.VIZE_LITERAL_WORK_DEADLINE_MS !== undefined,
  );
  const source = resolve(sourceArg);
  const artifacts = resolve(artifactArg);
  mkdirSync(artifacts, { recursive: true });
  const sourceTree = decode(
    run("git", ["rev-parse", "HEAD^{tree}"], source, artifacts, "expected-source-tree"),
  ).trim();
  assert(/^[a-f0-9]{40}$/.test(sourceTree));
  // Until a contract is selected, final retention compares the frozen pins.
  const final: FinalContext = {
    sourceSha: process.env.VIZE_UPSTREAM_RESULT_SOURCE_SHA ?? "",
    sourceTree,
    expectedLocks: locks,
  };
  const result = await withFinalSource(
    () => execute(source, artifacts, final),
    source,
    artifacts,
    final,
  );
  writeJson(join(artifacts, "result.json"), result);
}
if (import.meta.main) await main();
