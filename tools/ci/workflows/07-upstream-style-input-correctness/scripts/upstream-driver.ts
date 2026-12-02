import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { metadataCounts, validateMetadata, verifyCreusot } from "./literal-style-creusot.ts";
import { withFinalSource } from "./literal-style-final-source.ts";
import {
  array,
  decode,
  json,
  keys,
  object,
  parse,
  readJson,
  run,
  sha,
  string,
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import {
  inputCore,
  inputSource,
  inputTree,
  locks,
  nodeVersion,
  referenceSha256,
} from "./literal-style-pins.ts";
import { referenceContract, validateDirectory } from "./upstream-contracts.ts";
import { commands, plannedCounts } from "./upstream-protocol.ts";
import { selectedSummary } from "./upstream-summary.ts";

const prefix = "tools/ci/workflows/07-upstream-style-input-correctness/";
function verifyLocks(source: string): void {
  for (const [path, expected] of Object.entries(locks))
    assert.equal(sha(readFileSync(join(source, path))), expected, path);
}
function sourceGuard(source: string, artifacts: string): Json {
  const sourceSha = process.env.VIZE_UPSTREAM_SOURCE_SHA;
  const sourceTree = process.env.VIZE_UPSTREAM_SOURCE_TREE;
  const driver = process.env.VIZE_UPSTREAM_DRIVER_SHA;
  for (const value of [sourceSha, sourceTree, driver])
    assert(typeof value === "string" && /^[a-f0-9]{40}$/.test(value));
  assert.equal(driver, process.env.GITHUB_WORKFLOW_SHA, "frozen workflow revision");
  assert.deepEqual(
    decode(run("git", ["rev-parse", "HEAD", "HEAD^{tree}"], source, artifacts, "source-tree"))
      .trim()
      .split("\n"),
    [sourceSha, sourceTree],
  );
  assert.equal(
    decode(run("git", ["status", "--porcelain"], source, artifacts, "initial-source-status")),
    "",
  );
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", inputSource],
    source,
    artifacts,
    "owning-source-fetch",
  );
  const changes = decode(
    run(
      "git",
      ["diff", "--name-only", inputSource, "HEAD"],
      source,
      artifacts,
      "observer-only-diff",
    ),
  )
    .trim()
    .split("\n")
    .filter(Boolean);
  for (const path of changes)
    assert(
      path.startsWith(prefix) ||
        path === "docs/davinci/decisions/2026-12-03-upstream-style-input-protocol.md",
      `owning source changed ${path}`,
    );
  const inverse = run(
    "git",
    ["diff", "--binary", "--full-index", "--diff-algorithm=myers", "HEAD", inputSource],
    source,
    artifacts,
    "full-inverse",
  );
  const env = { ...process.env, GIT_INDEX_FILE: join(artifacts, "inverse.index") };
  run("git", ["read-tree", "HEAD"], source, artifacts, "inverse-read-tree", env);
  run(
    "git",
    ["apply", "--cached", join(artifacts, "full-inverse.stdout.bin")],
    source,
    artifacts,
    "inverse-apply",
    env,
  );
  assert.equal(
    decode(run("git", ["write-tree"], source, artifacts, "inverse-tree", env)).trim(),
    inputTree,
  );
  verifyLocks(source);
  return json({
    sourceSha,
    sourceTree,
    driver,
    inputCore,
    inputSource,
    inputTree,
    changes,
    inverseSha256: sha(inverse),
  });
}
function verifyHelpers(source: string, artifacts: string): Json {
  const folder = join(source, prefix, "scripts");
  const origin = keys(
    readJson(join(folder, "helper-origin.json")),
    ["schema", "source", "sourceRun", "sourceArtifactSha256", "files", "byteIdentical"],
    "qualified helper origin",
  );
  assert.equal(origin.schema, "vize-upstream-ci-helper-origin-v1");
  assert.equal(origin.source, "992bc2d4ae28e14e80386ef10376901d6ec4ce93");
  assert.equal(origin.sourceRun, 46988630859);
  assert.equal(
    origin.sourceArtifactSha256,
    "c5a40db0979d97cab121de8c8461a25e35b2f7ca4d56725698871bc7bd4a49dc",
  );
  assert.equal(origin.byteIdentical, true);
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", "992bc2d4ae28e14e80386ef10376901d6ec4ce93"],
    source,
    artifacts,
    "qualified-helper-source-fetch",
  );
  const rows = array(origin.files, "qualified helper files");
  assert.equal(rows.length, 7);
  const names: string[] = [];
  for (const value of rows) {
    const row = keys(value, ["name", "sha256"], "helper digest");
    const name = string(row.name, "helper name");
    assert(/^[a-z-]+\.ts$/.test(name));
    assert.equal(
      sha(readFileSync(join(folder, name))),
      string(row.sha256, "qualified helper hash"),
    );
    const qualified = run(
      "git",
      [
        "show",
        `992bc2d4ae28e14e80386ef10376901d6ec4ce93:tools/ci/workflows/07-literal-style-input-correctness/scripts/${name}`,
      ],
      source,
      artifacts,
      "qualified-" + name.replaceAll(".", "-"),
    );
    assert.equal(sha(qualified), row.sha256, "actual qualified helper blob");
    names.push(name);
  }
  assert.equal(new Set(names).size, 7);
  return json(origin);
}
async function execute(source: string, artifacts: string): Promise<Json> {
  const sourceState = sourceGuard(source, artifacts);
  const helpers = verifyHelpers(source, artifacts);
  const reference = readFileSync(join(source, prefix, "scripts/reference.json"));
  writeFileSync(join(artifacts, "frozen-reference.bin"), reference);
  assert.equal(sha(reference), referenceSha256);
  assert.equal(
    readFileSync(join(source, prefix, "scripts/reference.sha256"), "utf8").trim(),
    referenceSha256,
  );
  assert.deepEqual(parse(reference), { contract: referenceContract(), counts: plannedCounts });
  const guards = decode(
    run(
      process.execPath,
      [
        "--test",
        "--test-reporter=tap",
        join(dirname(fileURLToPath(import.meta.url)), "upstream-driver.test.ts"),
      ],
      source,
      artifacts,
      "driver-guards",
      {
        ...process.env,
        VIZE_UPSTREAM_TEST_ROOT: source,
        VIZE_UPSTREAM_TEST_ARTIFACTS: artifacts,
      },
    ),
  );
  for (const line of ["# tests 9", "# pass 9", "# fail 0", "# skipped 0"])
    assert(guards.split("\n").includes(line), line);
  const standard = verifyCreusot(source, artifacts);
  const env = {
    ...process.env,
    CARGO_TARGET_DIR: join(artifacts, "target"),
    TMPDIR: join(artifacts, "temporary-sfcs"),
    VIZE_UPSTREAM_INPUT_RECORDS: join(artifacts, "records"),
  };
  mkdirSync(env.TMPDIR, { recursive: true });
  mkdirSync(env.VIZE_UPSTREAM_INPUT_RECORDS, { recursive: true });
  const graphs: Json[] = [];
  for (const [lock, count] of Object.entries(metadataCounts)) {
    const manifest = lock.replace(/Cargo\.lock$/, "Cargo.toml");
    const owningPatch =
      lock === "tests/formal/creusot/Cargo.lock"
        ? ["--config", "patch.crates-io.creusot-std.path=" + JSON.stringify(standard)]
        : [];
    const bytes = run(
      "cargo",
      [
        ...owningPatch,
        "metadata",
        "--locked",
        "--format-version",
        "1",
        "--manifest-path",
        manifest,
      ],
      source,
      artifacts,
      "metadata-" + manifest.replaceAll("/", "-"),
      env,
    );
    graphs.push({
      lock,
      metadata: validateMetadata(
        parse(bytes),
        count,
        owningPatch.length === 0 ? undefined : standard,
      ),
    });
  }
  verifyLocks(source);
  const selected: Json[] = [];
  for (const command of commands) {
    const bytes = run("cargo", command.args, source, artifacts, command.label, env);
    selected.push({ label: command.label, result: selectedSummary(bytes, command.names) });
  }
  const comparison = validateDirectory(env.VIZE_UPSTREAM_INPUT_RECORDS, env.TMPDIR);
  return {
    schema: "vize-upstream-input-correctness-v1",
    source: sourceState,
    helpers,
    referenceSha256,
    graphs,
    selected,
    comparison,
    planned: json(plannedCounts),
    driverGuards: 9,
    finalSourceStateFile: "final-source-state.json",
    providerExecuted: false,
    sourceMapAssociationQualified: false,
    defaultChanged: false,
    performanceQualified: false,
  };
}
async function main(): Promise<void> {
  assert.equal(process.version, nodeVersion, "actual owner Node");
  const [sourceArg, artifactArg] = process.argv.slice(2);
  if (
    sourceArg === undefined ||
    artifactArg === undefined ||
    process.env.VIZE_LITERAL_WORK_DEADLINE_MS === undefined
  )
    throw new Error("Frozen source, evidence directory and absolute work deadline required");
  const source = resolve(sourceArg);
  const artifacts = resolve(artifactArg);
  mkdirSync(artifacts, { recursive: true });
  const result = await withFinalSource(() => execute(source, artifacts), source, artifacts, {
    sourceSha: process.env.VIZE_UPSTREAM_SOURCE_SHA ?? "",
    sourceTree: process.env.VIZE_UPSTREAM_SOURCE_TREE ?? "",
  });
  writeJson(join(artifacts, "result.json"), result);
}
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
