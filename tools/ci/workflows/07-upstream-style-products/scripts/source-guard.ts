import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import {
  coreSource,
  coreTree,
  dataPrefix,
  locks,
  productPaths,
  registryBaseSource,
} from "./protocol.ts";
const prefix = "tools/ci/workflows/07-upstream-style-products/";
const finalizer = "literal-style-final-source.ts";
const modifiedHelpers = new Set([
  finalizer,
  "literal-style-io.ts",
  "literal-style-process-owner.ts",
]);
const historicalHelper = (name: string): string =>
  "tests/_fixtures/byte-custody/" + prefix + "scripts/" + name;
function helper(value: unknown): Record<string, unknown> {
  const input = object(value, "helper identity");
  const name = string(input.name, "helper name");
  const historical =
    Object.hasOwn(input, "historicalSha256") || Object.hasOwn(input, "historicalPath");
  if (historical) assert(modifiedHelpers.has(name), "only three declared helpers may change");
  return keys(
    value,
    historical ? ["name", "sha256", "historicalSha256", "historicalPath"] : ["name", "sha256"],
    "helper pin",
  );
}
const observerData = new Set(
  [
    "bundle.json",
    "inputs.json",
    "package.json",
    "package-lock.json",
    "independent-reference-source.ts.txt",
    "independent-fixture-source.ts.txt",
    "reference-audit.json",
  ].map((name) => dataPrefix + "/" + name),
);
function observerPath(path: string): boolean {
  return (
    path.startsWith(prefix) ||
    observerData.has(path) ||
    path === ".github/workflows/07-upstream-style-products.yml" ||
    path === ".github/workflows/README.md" ||
    path === "tools/config/byte-custody.tsv" ||
    [...modifiedHelpers].some((name) => path === historicalHelper(name)) ||
    path === "docs/davinci/decisions/2026-12-04-upstream-style-products.md"
  );
}
export function assertObserverChanges(paths: readonly string[]): void {
  for (const path of paths) assert(observerPath(path), "owning source changed " + path);
}
export function productPath(path: string): boolean {
  return productPaths.some((owned) =>
    owned.endsWith("/") ? path.startsWith(owned) : path === owned,
  );
}
// The frozen contract replays the reviewed product source plus the observer
// patch alone. Any other change makes the candidate a different source, which
// only the current-source contract may qualify, and only while every reviewed
// product path keeps the frozen bytes.
export const frozenObserverReplay = "frozen-observer-replay";
export const currentSourceQualification = "current-source-qualification";
export type SourceContract = typeof frozenObserverReplay | typeof currentSourceQualification;
export function selectSourceContract(changes: readonly string[]): SourceContract {
  return changes.every(observerPath) ? frozenObserverReplay : currentSourceQualification;
}
export function assertCurrentSourceChanges(changes: readonly string[]): void {
  for (const path of changes)
    assert(
      !productPath(path),
      "current source changed reviewed product path " +
        path +
        "; a producer change needs a frozen observer rebind",
    );
}
export function observerChanges(
  source: string,
  artifacts: string,
  baseline = coreSource,
): string[] {
  const raw = run(
    "git",
    ["diff", "--no-renames", "--name-only", "-z", baseline, "HEAD"],
    source,
    artifacts,
    "observer-only-diff",
  );
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
  if (text === "") return [];
  assert(text.endsWith("\0"), "complete NUL-delimited changed paths");
  const paths = text.slice(0, -1).split("\0");
  assert(paths.every((path) => path.length > 0));
  return paths;
}
export function assertExecutedHelpers(
  source: string,
  executed: string,
  files: unknown,
  artifacts: string,
): Json {
  const checked = array(files, "all executed helper pins").map((value) => {
    const row = helper(value);
    const name = string(row.name, "helper name");
    assert(/^[a-z-]+\.ts$/.test(name));
    const original = readFileSync(join(source, name));
    const actual = readFileSync(join(executed, name));
    assert.equal(sha(original), row.sha256, "source helper pin " + name);
    assert.deepEqual(actual, original, "executed helper differs from source " + name);
    writeFileSync(join(artifacts, "executed-" + name + ".bin"), actual);
    return { name, bytes: actual.length, sha256: sha(actual) };
  });
  return json({ directory: executed, files: checked });
}
function helperRegistrations(files: unknown): string[] {
  const added = array(files, "all seven qualified helpers").map((value) => {
    const row = helper(value);
    const name = string(row.name, "helper name");
    const digest = string(row.sha256, "helper digest");
    assert(/^[a-z-]+\.ts$/.test(name) && /^[a-f0-9]{64}$/.test(digest));
    const path = prefix + "scripts/" + name;
    return `${path}\tsha256:${digest}\tenforced\t${prefix}scripts/helper-origin.json`;
  });
  assert.equal(added.length, 7);
  assert.equal(new Set(added).size, 7);
  return added;
}
function registryRows(table: Buffer): { headers: string[]; lines: string[] } {
  const lines = decode(table).split("\n");
  assert.equal(lines.pop(), "");
  const headers = lines.splice(0, 4);
  assert(
    headers.every((line) => line.startsWith("# ")),
    "four registry comments",
  );
  // Historical tables have a column-label row; the current generated table
  // begins its data immediately after the same four comments. Never discard
  // the first registration while reading either complete format.
  if (lines.at(0) === "path\tdigests\tclass\towners") headers.push(lines.shift()!);
  assert(
    lines.every((line) => line.split("\t").length === 4),
    "complete registry rows",
  );
  return { headers, lines };
}
export function assertRegistryExtension(base: Buffer, current: Buffer, files: unknown): void {
  const { headers, lines } = registryRows(base);
  const added = helperRegistrations(files);
  const registered = added.filter((row) => {
    const path = row.slice(0, row.indexOf("\t"));
    const existing = lines.filter((line) => line.startsWith(path + "\t"));
    assert(existing.length <= 1, "duplicate owning helper registration");
    if (existing.length === 0) return false;
    assert.equal(existing[0], row, "owning helper registration changed");
    return true;
  });
  assert(
    registered.length === 0 || registered.length === added.length,
    "owning source must contain all or none of the seven helper registrations",
  );
  // A later product child already owns these exact helper rows. Its complete
  // table is the authority; no unrelated row may change in the observer commit.
  const expected = registered.length
    ? base
    : Buffer.from([...headers, ...[...lines, ...added].sort(), ""].join("\n"));
  assert.deepEqual(current, expected, "only seven new or unchanged enforced registrations");
}
// A current source keeps its own unrelated registry rows; each of the seven
// helper registrations must still appear exactly once with its exact bytes.
export function assertRegistryRows(current: Buffer, files: unknown): void {
  const { lines } = registryRows(current);
  for (const row of helperRegistrations(files)) {
    const path = row.slice(0, row.indexOf("\t"));
    const existing = lines.filter((line) => line.startsWith(path + "\t"));
    assert.equal(existing.length, 1, "current source registers each helper once: " + path);
    assert.equal(existing[0], row, "owning helper registration changed");
  }
}
export function verifyLocks(
  source: string,
  expected: Readonly<Record<string, string>> = locks,
): void {
  assert.deepEqual(Object.keys(expected), Object.keys(locks), "all four owning locks");
  for (const [path, digest] of Object.entries(expected))
    assert.equal(sha(readFileSync(join(source, path))), digest, path);
}
// Records the current source's own lock bytes. The frozen pins stay the
// authority for the frozen contract; a current source is held to these bytes
// for the rest of its run, including final-source retention.
export function currentLocks(source: string, artifacts: string): Record<string, string> {
  const digests: Record<string, string> = {};
  for (const path of Object.keys(locks)) {
    const bytes = readFileSync(join(source, path));
    writeFileSync(join(artifacts, "initial-lock-" + path.replaceAll("/", "-") + ".bin"), bytes);
    digests[path] = sha(bytes);
  }
  return digests;
}
export function productListing(source: string, artifacts: string, revision: string): Buffer {
  const listing = run(
    "git",
    [
      "ls-tree",
      "-r",
      "-z",
      "--full-tree",
      revision,
      "--",
      ...productPaths.map((path) => path.replace(/\/$/, "")),
    ],
    source,
    artifacts,
    revision === "HEAD" ? "current-product-listing" : "reviewed-product-listing",
  );
  const names = decode(listing)
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => entry.slice(entry.indexOf("\t") + 1));
  for (const owned of productPaths)
    assert(
      names.some((name) => (owned.endsWith("/") ? name.startsWith(owned) : name === owned)),
      "reviewed product path is absent: " + owned,
    );
  return listing;
}
export type SourceGuard = {
  readonly contract: SourceContract;
  readonly locks: Readonly<Record<string, string>>;
  readonly evidence: Json;
};
export function sourceGuard(source: string, artifacts: string): SourceGuard {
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
  const changes = observerChanges(source, artifacts);
  const contract = selectSourceContract(changes);
  // The disposition names the exact candidate and the contract it is held to
  // before either contract's checks run, so a refusal keeps its own receipt.
  writeJson(
    join(artifacts, "source-contract.json"),
    json({
      contract,
      sourceSha,
      sourceTree,
      driver,
      reviewedProductSource: coreSource,
      reviewedProductTree: coreTree,
      changedPaths: changes.length,
      nonObserverPaths: changes.filter((path) => !observerPath(path)),
      productPaths: changes.filter(productPath),
    }),
  );
  const helperOrigin = keys(
    readJson(join(source, prefix, "scripts/helper-origin.json")),
    [
      "schema",
      "source",
      "sourceRun",
      "sourceArtifactSha256",
      "files",
      "byteIdentical",
      "finalizerRetainerPrefixUnchanged",
    ],
    "qualified helper origin",
  );
  if (contract === currentSourceQualification) {
    assertCurrentSourceChanges(changes);
    const reviewed = productListing(source, artifacts, coreSource);
    const current = productListing(source, artifacts, "HEAD");
    assert.deepEqual(current, reviewed, "current product bytes equal the reviewed product source");
    assertRegistryRows(
      readFileSync(join(source, "tools/config/byte-custody.tsv")),
      helperOrigin.files,
    );
    const owned = currentLocks(source, artifacts);
    verifyLocks(source, owned);
    return {
      contract,
      locks: owned,
      evidence: json({
        contract,
        sourceSha,
        sourceTree,
        driver,
        reviewedProductSource: coreSource,
        reviewedProductTree: coreTree,
        productListingSha256: sha(current),
        changes,
        locks: owned,
        frozenLockPins: locks,
      }),
    };
  }
  assertObserverChanges(changes);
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
  assertRegistryExtension(
    baselineRegistry,
    readFileSync(join(source, "tools/config/byte-custody.tsv")),
    helperOrigin.files,
  );
  verifyLocks(source);
  return {
    contract,
    locks,
    evidence: json({
      contract,
      sourceSha,
      sourceTree,
      driver,
      coreSource,
      coreTree,
      changes,
      inverseSha256: sha(inverse),
    }),
  };
}
export function helperGuard(source: string, artifacts: string): Json {
  const directory = join(source, prefix, "scripts");
  const origin = keys(
    readJson(join(directory, "helper-origin.json")),
    [
      "schema",
      "source",
      "sourceRun",
      "sourceArtifactSha256",
      "files",
      "byteIdentical",
      "finalizerRetainerPrefixUnchanged",
    ],
    "qualified helper provenance",
  );
  assert.equal(origin.schema, "vize-upstream-result-helper-origin-v4");
  assert.equal(origin.source, "992bc2d4ae28e14e80386ef10376901d6ec4ce93");
  assert.equal(origin.sourceRun, 46988630859);
  assert.equal(
    origin.sourceArtifactSha256,
    "c5a40db0979d97cab121de8c8461a25e35b2f7ca4d56725698871bc7bd4a49dc",
  );
  assert.equal(origin.byteIdentical, false);
  assert.equal(origin.finalizerRetainerPrefixUnchanged, false);
  const executed = assertExecutedHelpers(
    directory,
    dirname(fileURLToPath(import.meta.url)),
    origin.files,
    artifacts,
  );
  run(
    "git",
    ["fetch", "--no-tags", "--depth=1", "origin", string(origin.source, "qualified revision")],
    source,
    artifacts,
    "helper-source-fetch",
  );
  const names: string[] = [];
  const changedNames: string[] = [];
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
    if (row.historicalPath !== undefined) {
      assert.equal(row.historicalPath, historicalHelper(name));
      assert.equal(sha(actual), row.historicalSha256);
      assert.deepEqual(actual, readFileSync(join(source, historicalHelper(name))));
      const current = readFileSync(join(directory, name));
      assert.notEqual(sha(current), row.historicalSha256, "changed helper must really differ");
      changedNames.push(name);
      if (name === finalizer) {
        const marker = Buffer.from("export async function withFinalSource");
        const before = actual.indexOf(marker);
        const after = current.indexOf(marker);
        assert(before > 0 && after > 0);
        assert.notDeepEqual(
          current.subarray(0, after),
          actual.subarray(0, before),
          "v4 whole retainer is changed and needs current deadline/failure controls",
        );
      }
    } else assert.equal(sha(actual), row.sha256);
    names.push(name);
  }
  assert.equal(names.length, 7);
  assert.equal(new Set(names).size, 7);
  assert.deepEqual(
    [...names].sort(),
    [
      "literal-style-io.ts",
      "literal-style-process-owner.ts",
      finalizer,
      "literal-style-creusot.ts",
      "literal-style-deadline.ts",
      "literal-style-process-fixture.ts",
      "literal-style-descendant-fixture.ts",
    ].sort(),
    "all seven actual runtime helpers",
  );
  return json({
    ...origin,
    executed,
    unchangedRuntimeCopies: names.length - changedNames.length,
    modifiedRuntimeHelpers: changedNames,
    finalizerWrapperRequiresCurrentControls: true,
    finalizerWholeRetainerRequiresCurrentControls: true,
    historicalFinalizerPreserved: true,
  });
}
