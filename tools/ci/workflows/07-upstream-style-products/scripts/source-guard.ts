import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  array,
  decode,
  json,
  keys,
  object,
  readJson,
  run,
  sha,
  string,
  type Json,
} from "./literal-style-io.ts";
import { coreSource, coreTree, dataPrefix, locks, registryBaseSource } from "./protocol.ts";
const prefix = "tools/ci/workflows/07-upstream-style-products/";
const finalizer = "literal-style-final-source.ts";
const historicalFinalizer = "tests/_fixtures/byte-custody/" + prefix + "scripts/" + finalizer;
function helper(value: unknown): Record<string, unknown> {
  const name = string(object(value, "helper identity").name, "helper name");
  return keys(
    value,
    name === finalizer
      ? ["name", "sha256", "historicalSha256", "historicalPath"]
      : ["name", "sha256"],
    "helper pin",
  );
}
export function assertRegistryExtension(base: Buffer, current: Buffer, files: unknown): void {
  const lines = decode(base).split("\n");
  assert.equal(lines.pop(), "");
  const headers = lines.splice(0, 5);
  assert.equal(headers.at(4), "path\tdigests\tclass\towners");
  const added = array(files, "all seven qualified helpers").map((value) => {
    const row = helper(value);
    const name = string(row.name, "helper name");
    const digest = string(row.sha256, "helper digest");
    assert(/^[a-z-]+\.ts$/.test(name) && /^[a-f0-9]{64}$/.test(digest));
    const path = prefix + "scripts/" + name;
    assert(!lines.some((line) => line.startsWith(path + "\t")));
    return `${path}\tsha256:${digest}\tenforced\t${prefix}scripts/helper-origin.json`;
  });
  assert.equal(added.length, 7);
  assert.equal(new Set(added).size, 7);
  const expected = [...headers, ...[...lines, ...added].sort(), ""].join("\n");
  assert.deepEqual(current, Buffer.from(expected), "only seven new enforced registrations");
}
export function verifyLocks(source: string): void {
  for (const [path, expected] of Object.entries(locks))
    assert.equal(sha(readFileSync(join(source, path))), expected, path);
}
export function sourceGuard(source: string, artifacts: string): Json {
  const sourceSha = process.env.VIZE_UPSTREAM_RESULT_SOURCE_SHA;
  const driver = process.env.VIZE_UPSTREAM_RESULT_DRIVER_SHA;
  for (const value of [sourceSha, driver])
    assert(typeof value === "string" && /^[a-f0-9]{40}$/.test(value));
  assert.equal(driver, process.env.GITHUB_WORKFLOW_SHA);
  const identity = decode(
    run("git", ["rev-parse", "HEAD", "HEAD^{tree}"], source, artifacts, "source-tree"),
  )
    .trim()
    .split("\n");
  assert.equal(identity.length, 2);
  assert.equal(identity.at(0), sourceSha);
  const sourceTree = identity.at(1);
  assert(typeof sourceTree === "string" && /^[a-f0-9]{40}$/.test(sourceTree));
  assert.equal(
    decode(
      run(
        "git",
        ["status", "--porcelain", "--untracked-files=all"],
        source,
        artifacts,
        "initial-source-status",
      ),
    ),
    "",
  );
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", coreSource],
    source,
    artifacts,
    "owning-source-fetch",
  );
  const changes = decode(
    run(
      "git",
      ["diff", "--name-only", coreSource, "HEAD"],
      source,
      artifacts,
      "observer-only-diff",
    ),
  )
    .trim()
    .split("\n")
    .filter(Boolean);
  const data = new Set(
    [
      "bundle.json",
      "inputs.json",
      "package.json",
      "package-lock.json",
      "independent-reference-source.ts.txt",
      "independent-fixture-source.ts.txt",
      "reference-audit.json",
    ].map((name) => `${dataPrefix}/${name}`),
  );
  for (const path of changes)
    assert(
      path.startsWith(prefix) ||
        data.has(path) ||
        path === ".github/workflows/07-upstream-style-products.yml" ||
        path === ".github/workflows/README.md" ||
        path === "tools/config/byte-custody.tsv" ||
        path === historicalFinalizer ||
        path === "docs/davinci/decisions/2026-12-04-upstream-style-products.md",
      `owning source changed ${path}`,
    );
  const inverse = run(
    "git",
    ["diff", "--binary", "--full-index", "--diff-algorithm=myers", "HEAD", coreSource],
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
    coreTree,
  );
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", registryBaseSource],
    source,
    artifacts,
    "registry-base-fetch",
  );
  const baselineRegistry = run(
    "git",
    ["show", `${registryBaseSource}:tools/config/byte-custody.tsv`],
    source,
    artifacts,
    "core-byte-custody",
  );
  const helperOrigin = keys(
    readJson(join(source, prefix, "scripts/helper-origin.json")),
    ["schema", "source", "sourceRun", "sourceArtifactSha256", "files", "byteIdentical"],
    "qualified helper origin",
  );
  assertRegistryExtension(
    baselineRegistry,
    readFileSync(join(source, "tools/config/byte-custody.tsv")),
    helperOrigin.files,
  );
  verifyLocks(source);
  return json({
    sourceSha,
    sourceTree,
    driver,
    coreSource,
    coreTree,
    changes,
    inverseSha256: sha(inverse),
  });
}
export function helperGuard(source: string, artifacts: string): Json {
  const directory = join(source, prefix, "scripts");
  const origin = keys(
    readJson(join(directory, "helper-origin.json")),
    ["schema", "source", "sourceRun", "sourceArtifactSha256", "files", "byteIdentical"],
    "qualified helper provenance",
  );
  assert.equal(origin.schema, "vize-upstream-result-helper-origin-v2");
  assert.equal(origin.source, "992bc2d4ae28e14e80386ef10376901d6ec4ce93");
  assert.equal(origin.sourceRun, 46988630859);
  assert.equal(
    origin.sourceArtifactSha256,
    "c5a40db0979d97cab121de8c8461a25e35b2f7ca4d56725698871bc7bd4a49dc",
  );
  assert.equal(origin.byteIdentical, false);
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", string(origin.source, "qualified revision")],
    source,
    artifacts,
    "helper-source-fetch",
  );
  const names: string[] = [];
  for (const value of array(origin.files, "all seven qualified helpers")) {
    const row = helper(value);
    const name = string(row.name, "helper name");
    assert(/^[a-z-]+\.ts$/.test(name));
    assert.equal(sha(readFileSync(join(directory, name))), row.sha256);
    const actual = run(
      "git",
      [
        "show",
        `992bc2d4ae28e14e80386ef10376901d6ec4ce93:tools/ci/workflows/07-literal-style-input-correctness/scripts/${name}`,
      ],
      source,
      artifacts,
      "qualified-" + name.replaceAll(".", "-"),
    );
    if (name === finalizer) {
      assert.equal(row.historicalPath, historicalFinalizer);
      assert.equal(sha(actual), row.historicalSha256);
      assert.deepEqual(actual, readFileSync(join(source, historicalFinalizer)));
      const current = readFileSync(join(directory, name));
      const marker = Buffer.from("export async function withFinalSource");
      const before = actual.indexOf(marker);
      const after = current.indexOf(marker);
      assert(before > 0 && before === after);
      assert.deepEqual(
        current.subarray(0, after),
        actual.subarray(0, before),
        "qualified raw final-source retainer unchanged; only wrapper refactored",
      );
    } else assert.equal(sha(actual), row.sha256);
    names.push(name);
  }
  assert.equal(names.length, 7);
  assert.equal(new Set(names).size, 7);
  assert(names.includes(finalizer));
  return json({
    ...origin,
    unchangedRuntimeCopies: 6,
    finalizerWrapperRequiresCurrentControls: true,
    historicalFinalizerPreserved: true,
  });
}
