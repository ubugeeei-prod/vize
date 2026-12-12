import { readAutomationPrograms } from "./support/automation-source.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  compileProbe,
  diagnosticReceipt,
  literalPath,
  literalPrefixes,
  probeVariant,
} from "../../tools/support/compat/github/canonical-corpus-io-probe.mjs";
import { gitObjectId } from "../../tools/support/compat/github/canonical-corpus-inventory.mjs";
import { qualifyProbeVectors } from "../../tools/support/compat/github/canonical-corpus-finite-walk.mjs";
import { parseNativeVector } from "../../tools/support/compat/github/canonical-corpus-native-walk.ts";
import { observerProcesses } from "../../tools/support/compat/github/canonical-corpus-shard-plan.ts";

const temporary = mkdtempSync(join(tmpdir(), "canonical-io-control-"));
after(() => rmSync(temporary, { recursive: true, force: true }));
const source = readFileSync("tests/davinci_test_support/src/corpus.rs");
const tools = compileProbe(source, join(temporary, "harness"));
const originalTools = compileProbe(
  readFileSync("tests/tooling/fixtures/canonical_corpus_collector_original.rs"),
  join(temporary, "original-harness"),
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const expected = (logical, bytes) => [
  logical,
  hash(bytes),
  bytes.length,
  gitObjectId("blob", bytes),
];
const rows = (directory) =>
  readFileSync(join(directory, "operations.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));

void test("serialized IO evidence retains source custody without becoming a snapshot receipt", () => {
  const identity = Object.freeze({
    schema: "vize.canonical-corpus-identity",
    version: 1,
    repository: "ubugeeei-prod/vize",
    sha: "a".repeat(40),
    tree: "b".repeat(40),
    runId: 123,
    attempt: 2,
    files: 3,
  });
  const summaries = [
    { name: "full-short", success: true },
    { name: "full-manifest", success: false },
  ];
  const census = { originalKernelFiles: 4, originalKernelJellyfinFiles: 3 };
  const receipt = JSON.parse(JSON.stringify(diagnosticReceipt(identity, summaries, census)));
  assert.equal(receipt.schema, "vize.canonical-corpus-io-diagnostic");
  for (const key of ["repository", "sha", "tree", "runId", "attempt"])
    assert.equal(receipt[key], identity[key]);
  assert.deepEqual(receipt.summaries, summaries);
  assert.equal(receipt.files, 3);
  assert.equal(receipt.originalKernelFiles, 4);
  assert.equal(receipt.originalKernelJellyfinFiles, 3);
  assert.equal(receipt.success, false, "A failing original case cannot be reported as successful");
  assert.equal(identity.schema, "vize.canonical-corpus-identity");
});

void test("probe qualification observes the archived census without pinning host loop depth", () => {
  const bytes = Buffer.from("<template>source</template>\n");
  const pathsAtDepth = (depth) => [
    "Other.vue",
    ...Array.from(
      { length: depth },
      (_, index) => `jellyfin-vue/${"packaging/deb/root/".repeat(depth - index - 1)}Source.vue`,
    ),
  ];
  const asVector = (paths) => Buffer.from(`${paths.join("\0")}\0`);
  const finitePaths = pathsAtDepth(2);
  const vector = asVector(finitePaths);
  const finite = finitePaths.map((path) => expected(path, bytes));
  for (const depth of [3, 5]) {
    const artifact = mkdtempSync(join(temporary, "probe-census-"));
    const originalPaths = pathsAtDepth(depth);
    const originalVector = asVector(originalPaths);
    const originalFiles = originalPaths.map((path) => expected(path, bytes));
    writeFileSync(join(artifact, "native-vector.nul"), vector);
    writeFileSync(join(artifact, "original-kernel-vector.nul"), originalVector);
    writeFileSync(join(artifact, "original-kernel-files.json"), JSON.stringify(originalFiles));
    const identity = {
      files: finite.length,
      filesSha256: hash(JSON.stringify(finite)),
      nativeWalk: {
        vectorSha256: hash(vector),
        originalVectorSha256: hash(originalVector),
        originalFilesSha256: hash(JSON.stringify(originalFiles)),
      },
    };
    const qualify = () => qualifyProbeVectors(artifact, identity, finite, parseNativeVector);
    assert.deepEqual(qualify(), {
      vector,
      paths: finitePaths,
      census: { originalKernelFiles: depth + 1, originalKernelJellyfinFiles: depth },
    });

    // A shorter host observation is allowed, but a shorter copy of this
    // run's recorded vector is not.
    writeFileSync(join(artifact, "original-kernel-vector.nul"), asVector(originalPaths.slice(1)));
    assert.throws(qualify, /Original kernel vector changed/);
    writeFileSync(join(artifact, "original-kernel-vector.nul"), originalVector);
    writeFileSync(
      join(artifact, "original-kernel-files.json"),
      JSON.stringify(originalFiles.slice(1)),
    );
    assert.throws(qualify, /Original kernel bytes changed/);
  }
});

void test("literal manifest spelling survives every source operation and prefix observation", () => {
  const workspace = join(temporary, "cycle");
  const root = `${workspace}/tests/_fixtures/_git`;
  mkdirSync(`${workspace}/tests/davinci_test_support`, { recursive: true });
  mkdirSync(`${root}/jellyfin-vue/packaging/deb`, { recursive: true });
  mkdirSync(`${root}/jellyfin-vue/src`, { recursive: true });
  const bytes = Buffer.from("<template>whole 日本語 𐀀\r\n</template>\r\n");
  writeFileSync(`${root}/jellyfin-vue/src/Whole.vue`, bytes);
  symlinkSync("../..", `${root}/jellyfin-vue/packaging/deb/root`);
  const vector = execFileSync(originalTools.collector, [root]);
  const paths = parseNativeVector(vector);
  assert(paths.length > 20, "Keep aliases through the observed native boundary");
  assert.equal(new Set(paths).size, paths.length);
  const longRoot = `${workspace}/tests/davinci_test_support/../../tests/_fixtures/_git`;
  assert.equal(literalPath(longRoot, paths[0]), `${longRoot}/${paths[0]}`);
  assert(
    literalPrefixes(literalPath(longRoot, paths[0])).some((prefix) =>
      prefix.endsWith("davinci_test_support/.."),
    ),
  );
  const summaries = [root, longRoot].map((spelling, index) =>
    probeVariant({
      binary: originalTools.binary,
      root: spelling,
      vector,
      expected: paths.map((path) => expected(path, bytes)),
      directory: join(workspace, `proof-${index}`),
    }),
  );
  for (const summary of summaries) {
    assert.equal(summary.selected, paths.length);
    assert.equal(summary.frameCount, paths.length * 4);
    assert.equal(summary.success, true);
    assert.equal(summary.nodeSequenceSha256, summary.rustSequenceSha256.file_open);
    assert.equal(summary.nodeSequenceSha256, summary.rustSequenceSha256.read_to_string);
  }
  assert.equal(summaries[0].nodeSequenceSha256, summaries[1].nodeSequenceSha256);
  const finiteVector = execFileSync(tools.collector, [root]);
  assert.deepEqual(parseNativeVector(finiteVector), [
    "jellyfin-vue/packaging/deb/root/src/Whole.vue",
    "jellyfin-vue/src/Whole.vue",
  ]);
  for (const [index, spelling] of [root, longRoot].entries()) {
    const successor = probeVariant({
      binary: tools.binary,
      root: spelling,
      vector: finiteVector,
      expected: parseNativeVector(finiteVector).map((path) => expected(path, bytes)),
      directory: join(workspace, `successor-proof-${index}`),
    });
    assert.equal(successor.success, true);
    assert.equal(successor.selected, 2);
    assert.equal(successor.frameCount, 8);
  }
  const longRows = rows(join(workspace, "proof-1"));
  assert(
    longRows.every(
      (row) =>
        row.path.startsWith(`${longRoot}/`) &&
        row.node.matchesSnapshot &&
        Object.values(row.matches).every(Boolean),
    ),
  );
});

void test("missing selected sources stay in the whole vector and retain fatal original IO errors", () => {
  const root = join(temporary, "missing");
  mkdirSync(root);
  const bytes = Buffer.from("<template>retained</template>\n");
  writeFileSync(join(root, "Retained.vue"), bytes);
  const vector = Buffer.from("Missing.vue\0Retained.vue\0");
  const directory = join(temporary, "missing-proof");
  const summary = probeVariant({ binary: tools.binary, root, vector, directory });
  assert.equal(summary.selected, 2);
  assert.equal(summary.frameCount, 8);
  assert.equal(summary.success, false);
  assert.equal(summary.collectedVectorMatches, false);
  assert.equal(hash(readFileSync(join(directory, "rust-frames.bin"))), summary.framesSha256);
  const operations = rows(directory);
  assert.deepEqual(
    operations.map((row) => row.logical),
    ["Missing.vue", "Retained.vue"],
  );
  assert.equal(operations[0].node.code, "ENOENT");
  for (const operation of ["stat", "file_open", "read_to_string"]) {
    assert.equal(operations[0].rust[operation].status, "error");
    assert.match(operations[0].rust[operation].detail, /NotFound.*raw_os_error/);
  }
  assert.equal(operations[1].matches.file_open, true);
  assert.equal(operations[1].matches.read_to_string, true);
});

void test("invalid UTF8 remains a fatal read_to_string failure while whole binary bytes are retained", () => {
  const root = join(temporary, "utf8");
  mkdirSync(root);
  const bytes = Buffer.from([0x61, 0xff, 0x62, 0x0d, 0x0a]);
  writeFileSync(join(root, "Invalid.vue"), bytes);
  const directory = join(temporary, "utf8-proof");
  const summary = probeVariant({
    binary: tools.binary,
    root,
    vector: Buffer.from("Invalid.vue\0"),
    expected: [expected("Invalid.vue", bytes)],
    directory,
  });
  assert.equal(summary.success, false);
  assert.equal(summary.collectedVectorMatches, true);
  assert.equal(hash(readFileSync(join(directory, "rust-frames.bin"))), summary.framesSha256);
  const [operation] = rows(directory);
  assert.equal(operation.node.matchesSnapshot, true);
  assert.equal(operation.matches.file_open, true);
  assert.equal(operation.rust.read_to_string.status, "error");
  assert.match(operation.rust.read_to_string.detail, /InvalidData/);
});

void test("diagnostics cannot suppress the ordinary SSR worker or become an accepted gate failure", () => {
  const workflow = readAutomationPrograms(".github/workflows/07-canonical-corpus.yml", "utf8");
  const diagnostic = workflow.indexOf("- name: Diagnose complete original corpus source IO");
  const ssr = workflow.indexOf("- name: Run L4 SSR and pug L1 differential corpora");
  const fatal = workflow.indexOf("- name: Require complete source IO diagnostic success");
  const upload = workflow.indexOf("- name: Upload required observer evidence");
  assert(ssr > 0 && ssr < diagnostic && diagnostic < fatal && fatal < upload);
  assert.match(workflow.slice(diagnostic, fatal), /continue-on-error: true/);
  assert.match(
    workflow.slice(diagnostic, fatal),
    /always\(\).*steps\.corpus_snapshot\.outcome == 'success'/,
    "Collect diagnostic evidence after an original SSR failure without adding warmup before it",
  );
  assert.match(workflow.slice(fatal, upload), /always\(\).*steps\.corpus_io\.outcome != 'success'/);
  assert.match(workflow.slice(fatal, upload), /exit 1/);
  assert.match(
    workflow.slice(ssr, diagnostic),
    /run: node tools\/support\/compat\/github\/canonical-corpus-shards\.ts run ssr-pug ssr-pug\.log\n/,
  );
  // The ordinary worker still runs the complete SSR binary and the pug corpus.
  assert.deepEqual(
    [
      ...new Set(
        observerProcesses("ssr-pug").map((entry) => `${entry.suite.package}:${entry.suite.test}`),
      ),
    ],
    ["vize_atelier_ssr:davinci_ssr_corpus", "vize_l1_to_l2:davinci_pug_corpus"],
  );
});
