/** Source-bound cache integrity control. No product latency ranking is produced. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  binaryEvidence,
  corpusInventory,
  invocationSucceeded,
  observationEnvironment,
  runObservation,
  sha256,
  writeJson,
} from "../../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import { OBSERVATION_CACHE_POLICY } from "../../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import { packet } from "./cache-campaign-packet.ts";
import { encoded, exactKeys, object, sha, strings } from "./cache-campaign-schema.ts";

const planFile = process.argv[2];
assert(planFile, "expected frozen control plan");
const plan: unknown = JSON.parse(readFileSync(planFile, "utf8"));
object(plan, "control plan required");
exactKeys(
  plan,
  ["source", "cli", "buildReceipt", "backend", "vue", "input", "out", "observerSource"],
  "unknown control plan fields",
);
for (const key of ["source", "cli", "buildReceipt", "backend", "vue", "input", "out"])
  assert(typeof plan[key] === "string" && plan[key].length > 0, `missing ${key}`);
object(plan.observerSource, "exact common observer source binding required");
exactKeys(plan.observerSource, ["commit", "files"], "unknown observer source binding fields");
assert.equal(plan.observerSource.commit, "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75");
object(plan.observerSource.files, "observer file hashes required");
const observerFiles = [
  "tools/benchmarks/scripts/pr-performance-observation-evidence.ts",
  "tools/benchmarks/scripts/pr-performance-invocation-cache.ts",
] as const;
const frozenObserverHashes = {
  "tools/benchmarks/scripts/pr-performance-observation-evidence.ts":
    "6425b85ef4d79af2b30d6798ca74ff2aea7f5bf835924b95dd297e876833e0cb",
  "tools/benchmarks/scripts/pr-performance-invocation-cache.ts":
    "6b3e9fb300ca007ce2cfdea501882f067129f1e7c495db8e06fe4d3fe9a3a3c9",
} as const;
assert.deepEqual(plan.observerSource.files, frozenObserverHashes, "unbound observer plan hashes");
exactKeys(
  plan.observerSource.files,
  [...observerFiles],
  "complete exact observer helper binding required",
);
for (const path of observerFiles)
  assert.equal(
    sha256(fileURLToPath(new URL(`../../${path}`, import.meta.url))),
    plan.observerSource.files[path],
    `common observer source changed: ${path}`,
  );
const source = String(plan.source),
  cli = realpathSync(String(plan.cli)),
  backend = realpathSync(String(plan.backend)),
  vue = realpathSync(String(plan.vue)),
  input = realpathSync(String(plan.input)),
  out = resolve(String(plan.out));
assert.match(source, /^[0-9a-f]{40}$/);
assert.equal(existsSync(out), false, "control evidence must start empty");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "frozen-plan.json"), readFileSync(planFile));
const build: unknown = JSON.parse(readFileSync(String(plan.buildReceipt), "utf8"));
object(build, "source-bound normal build receipt required");
assert.equal(build.sourceSha, source);
assert.equal(build.binarySha256, sha256(cli));
assert.equal(build.targetStartedEmpty, true);
assert.equal(build.allocation, false);
object(build.profile, "normal profile required");
assert.equal(build.profile.name, "ci-opt");
object(build.profile.artifact, "normal optimized artifact required");
assert.equal(build.profile.artifact.opt_level, "3");
assert.equal(build.profile.artifact.test, false);
assert.equal(build.profile.artifact.debug_assertions, false);
object(build.cargoArtifact, "Cargo artifact custody required");
strings(build.cargoArtifact.features, "normal source features required");
assert(build.cargoArtifact.features.includes("default"));
assert(build.cargoArtifact.features.includes("glyph"));
assert(build.cargoArtifact.features.includes("maestro"));
assert(typeof build.rustc === "string" && build.rustc.startsWith("rustc 1.100.0 "));
writeJson(join(out, "build-receipt.json"), build);
assert.equal(sha256(backend), "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4");
assert.equal(
  sha256(join(vue, "package.json")),
  "cee6c3f39c78ad85415fa0afbfd19fd3f9fdee0f04d92f1d33ce1fcc3ad757b9",
);
const vueMetadata: unknown = JSON.parse(readFileSync(join(vue, "package.json"), "utf8"));
object(vueMetadata, "pinned Vue metadata required");
assert.equal(vueMetadata.version, "3.6.0-beta.10");
const reference = fileURLToPath(new URL("./original-stdout.json", import.meta.url));
assert.equal(sha256(reference), "4374f6b91ea3030a1f89d655dbce2ace3fb2168d2964d997296cc3df69c5f807");
const expected = packet(readFileSync(reference));
assert.equal(
  sha(encoded(expected)),
  "8d47ad622a47eeff768bba141d2492cf84d6d56ca6631ecd92492ad4dae9e029",
);
assert.equal(expected.fileCount, 1001);
assert.equal(expected.errorCount, 700);
assert.equal(expected.warningCount, 0);
const program = expected.programs[0];
assert(program);
object(program.compilerOptions.paths, "original paths required");
strings(program.compilerOptions.paths.vue, "original Vue provider required");
assert.equal(program.compilerOptions.paths.vue.length, 1);
const oldProvider = program.compilerOptions.paths.vue[0];
assert(oldProvider);
program.compilerOptions.paths.vue = [vue];
writeJson(join(out, "reference-binding.json"), {
  originalRun: 46912894237,
  originalSource: "c773ec34518e1eb325a48efa28cb49c8394ec1e9",
  originalFileSha256: sha256(reference),
  providerAdaptation: {
    field: "programs[0].compilerOptions.paths.vue[0]",
    before: oldProvider,
    after: vue,
    version: vueMetadata.version,
    packageJsonSha256: sha256(join(vue, "package.json")),
  },
  policy: "no other field rewrites/drops; retain programs/options/diagnostics/duplicates",
});
writeJson(join(out, "expected-derived-packet.json"), expected);
const corpus = corpusInventory(input);
const originalCorpusPath = fileURLToPath(new URL("./original-corpus.json", import.meta.url));
assert.equal(
  sha256(originalCorpusPath),
  "496d30e74eebdf7156f0e243cb8138b84b0dcc098c2f66722d42adf94da9409d",
);
const originalCorpus: unknown = JSON.parse(readFileSync(originalCorpusPath, "utf8"));
object(originalCorpus, "original corpus manifest required");
assert.equal(
  originalCorpus.sha256,
  "36ea34653dfe8c5d80ffb029b3b9d3af3a903d8c17eb30090676a2f31cad24cc",
);
const config: unknown = JSON.parse(readFileSync(join(input, "tsconfig.json"), "utf8"));
object(config, "derived config required");
object(config.compilerOptions, "derived compiler options required");
object(config.compilerOptions.paths, "derived paths required");
assert.deepEqual(config.compilerOptions.paths.vue, [vue]);
assert.equal(
  readFileSync(join(input, "tsconfig.json"), "utf8"),
  JSON.stringify(config, null, 2) + "\n",
);
config.compilerOptions.paths.vue = [oldProvider];
const originalConfig = Buffer.from(JSON.stringify(config, null, 2) + "\n");
const restoredFiles = corpus.files.map((file) =>
  file.path === "tsconfig.json"
    ? { ...file, bytes: originalConfig.length, sha256: sha(originalConfig) }
    : file,
);
assert.deepEqual(
  restoredFiles,
  originalCorpus.files,
  "input change beyond the single pinned provider mapping",
);
assert.deepEqual(corpus.links, originalCorpus.links);
assert.equal(
  sha(encoded(corpus.files.filter((file) => file.path.endsWith(".vue")))),
  "cab8a5930bc8e2fe036985bb7626636649f095681e6549496301119c4e1143f3",
);
const binary = binaryEvidence(cli, join(out, "version", "cli"), 120000);
const runtime = binaryEvidence(backend, join(out, "version", "backend"), 120000);
assert.equal(binary.versionStatus, 0);
assert.equal(runtime.versionStatus, 0);
assert.equal(runtime.version.trim(), "Version 7.0.2");
const invocations: unknown[] = [];
const cacheRoots = new Set<string>();
const child = fileURLToPath(new URL("./execute-native.ts", import.meta.url));
for (const threads of [1, "max"] as const) {
  const env = observationEnvironment(threads);
  env.GOMAXPROCS = "8";
  for (const phase of ["A1", "A2", "A2-repeat", "A1-repeat", "A1-rss", "A2-rss"]) {
    const owner = join(out, `check-${threads}`, phase);
    const witness = join(owner, "native-cache");
    const args = [
      "check",
      ".",
      "--quiet",
      "--no-config",
      "--format",
      "json",
      "--tsconfig",
      join(input, "tsconfig.json"),
      "--corsa-path",
      backend,
      ...(threads === 1 ? ["--servers", "1"] : []),
    ];
    const run = runObservation({
      executable: process.execPath,
      args: [child, cli, witness, ...args],
      cwd: input,
      env,
      rawDir: join(owner, "raw"),
      timeoutMs: 120000,
      memory: phase.endsWith("rss"),
    });
    assert.equal(invocationSucceeded(run, true), true, run.stderr);
    assert.equal(run.receipt.status, 1, "frozen 700-error packet retains actual exit1");
    const stdout = readFileSync(join(witness, "stdout.bin"));
    assert(stdout.equals(Buffer.from(stdout.toString("utf8"))), "invalid UTF-8 packet bytes");
    assert.deepEqual(packet(stdout), expected, "complete native packet changed");
    assert.equal(
      readFileSync(join(witness, "stderr.bin")).length,
      0,
      "frozen empty native stderr changed",
    );
    const cache: unknown = JSON.parse(readFileSync(join(witness, "cache-witness.json"), "utf8"));
    object(cache, "actual cache witness required");
    object(cache.child, "normal CLI verdict required");
    assert.equal(cache.child.status, 1);
    assert.equal(cache.child.signal, null);
    assert.equal(cache.child.error, null);
    assert.equal(cache.cliBefore, binary.sha256);
    assert.equal(cache.cliAfter, binary.sha256);
    assert(Array.isArray(cache.files));
    assert(
      cache.files.some((file: unknown) => {
        object(file, "receipt file evidence required");
        return typeof file.key === "string" && file.key.length > 0;
      }),
      "normal CLI did not materialize a receipt in requested roots",
    );
    assert(
      cache.files.some((file: unknown) => {
        object(file, "build info evidence required");
        return file.key === null;
      }),
      "normal CLI did not materialize build info in requested roots",
    );
    assert.equal(existsSync(run.receipt.cache.root), false, "common wrapper cleanup must complete");
    assert.equal(cacheRoots.has(run.receipt.cache.root), false, "a cache root was reused");
    cacheRoots.add(run.receipt.cache.root);
    assert.equal(corpusInventory(input).sha256, corpus.sha256, "complete input corpus changed");
    invocations.push({ threads, phase, receipt: run.receipt, cache });
  }
}
assert.equal(sha256(cli), binary.sha256);
assert.equal(sha256(backend), runtime.sha256);
writeJson(join(out, "integrity.json"), {
  schema: "vize.observer-native-cache-integrity",
  version: 1,
  source,
  frozenPlanSha256: sha256(planFile),
  observerSource: plan.observerSource,
  qualificationSources: Object.fromEntries(
    [
      "run-native-control.ts",
      "execute-native.ts",
      "cache-campaign-packet.ts",
      "cache-campaign-schema.ts",
    ].map((name) => [name, sha256(fileURLToPath(new URL(`./${name}`, import.meta.url)))]),
  ),
  cachePolicy: OBSERVATION_CACHE_POLICY,
  normalCli: binary,
  backend: runtime,
  corpus,
  qualified: true,
  performanceQualified: false,
  interpretation:
    "same binary ABBA/RSS integrity only; Node wrapper and witness IO overhead is never product latency",
  invocations,
});
