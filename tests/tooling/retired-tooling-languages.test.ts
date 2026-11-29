import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkedRustTheorems,
  retiredToolingLanguage,
  retiredToolingLanguages as languages,
  independentGraphTheory,
  retiredToolingLedger as ledgerPath,
  type RetiredToolingLanguage as Language,
} from "../../tools/support/retired-tooling-languages.ts";

// Python, Lean, MoonBit and `.mjs` tooling were retired by the maintainer on
// 2026-10-13 (#8840). Python, MoonBit and `.mjs` tooling are rewritten in strictly
// typed TypeScript and Lean proofs become Rust Kani harnesses. The ledger lists
// every file that still waits for its port, and this test makes the ledger a ratchet.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const byteCustody = "tools/config/byte-custody.tsv";
const testsProject = "tests/tsconfig.json";
const replacement: Readonly<Record<Language, string>> = {
  py: "write TypeScript instead",
  lean: "write a Rust Kani harness instead",
  mbt: "write TypeScript instead",
  mjs: "write strictly typed TypeScript that Node runs directly instead",
};

interface PermanentPrefix {
  readonly language: Language;
  readonly prefix: string;
  readonly reason: string;
}
interface PinnedFile {
  readonly path: string;
  readonly by: string;
}
interface Ledger {
  readonly permanent: readonly PermanentPrefix[];
  readonly pinned: readonly PinnedFile[];
  readonly retiring: Readonly<Record<Language, readonly string[]>>;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLanguage(value: unknown): value is Language {
  return languages.some((language) => language === value);
}

function stringList(value: unknown, label: string): readonly string[] {
  assert.ok(Array.isArray(value), `${label} must be an array`);
  const entries: string[] = [];
  for (const entry of value as readonly unknown[]) {
    assert.equal(typeof entry, "string", `${label} entries must be strings`);
    entries.push(entry as string);
  }
  return entries;
}

function parseLedger(text: string): Ledger {
  const parsed: unknown = JSON.parse(text);
  assert.ok(isRecord(parsed), "the ledger must be an object");
  assert.ok(Array.isArray(parsed.permanent), "permanent must be an array");
  const permanent: PermanentPrefix[] = [];
  for (const entry of parsed.permanent as readonly unknown[]) {
    assert.ok(isRecord(entry), "permanent entries must be objects");
    const { language, prefix, reason } = entry;
    assert.ok(isLanguage(language), "permanent entries name a retired language");
    assert.ok(typeof prefix === "string" && prefix.endsWith("/"), "prefix is a directory");
    assert.ok(typeof reason === "string" && reason.length > 0, "permanent entries give a reason");
    permanent.push({ language, prefix, reason });
  }
  assert.ok(Array.isArray(parsed.pinned), "pinned must be an array");
  const pinned: PinnedFile[] = [];
  for (const entry of parsed.pinned as readonly unknown[]) {
    assert.ok(isRecord(entry), "pinned entries must be objects");
    const { path: file, by } = entry;
    assert.ok(typeof file === "string" && typeof by === "string", "pinned entries name two files");
    pinned.push({ path: file, by });
  }
  assert.ok(isRecord(parsed.retiring), "retiring must be an object");
  assert.deepEqual(Object.keys(parsed.retiring).sort(), [...languages].sort());
  const retiring = parsed.retiring;
  return {
    permanent,
    pinned,
    retiring: {
      py: stringList(retiring.py, "retiring.py"),
      lean: stringList(retiring.lean, "retiring.lean"),
      mbt: stringList(retiring.mbt, "retiring.mbt"),
      mjs: stringList(retiring.mjs, "retiring.mjs"),
    },
  };
}

function git(args: readonly string[]): { readonly status: number | null; readonly stdout: string } {
  const run = spawnSync("git", [...args], { cwd: repoRoot, encoding: "utf8", maxBuffer: 1 << 26 });
  return { status: run.status, stdout: run.stdout };
}

function comparisonBase(t: TestContext): string | undefined {
  const base = process.env.BASE_SHA ?? "";
  if (!/^[0-9a-f]{40}$/u.test(base) || /^0+$/u.test(base)) {
    t.skip("no comparison base in this run");
    return undefined;
  }
  if (git(["cat-file", "-e", `${base}^{commit}`]).status !== 0) {
    t.skip("the comparison base is not fetched in this checkout");
    return undefined;
  }
  return base;
}

// Directory globs are scope; every other entry is one file that is not typed yet.
function untypedTests(text: string): readonly string[] {
  const project: unknown = JSON.parse(text);
  assert.ok(isRecord(project), `${testsProject} must be an object`);
  return stringList(project.exclude, `${testsProject} exclude`).filter(
    (entry) => !entry.includes("*"),
  );
}

function relativeModules(file: string): readonly string[] {
  const source = readFileSync(path.join(repoRoot, file), "utf8");
  return [...source.matchAll(/["'](\.{1,2}\/[^"'\n]+\.mjs)["']/gu)].map(([, specifier]) =>
    path.posix.join(path.posix.dirname(file), specifier),
  );
}

function comparePaths(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

// The tooling planner selects this test with the same language rule.
function retiringFiles(ledger: Ledger, language: Language, tracked: readonly string[]) {
  const prefixes = ledger.permanent
    .filter((entry) => entry.language === language)
    .map((entry) => entry.prefix);
  const checked = checkedRustTheorems(tracked);
  return tracked
    .filter(
      (file) =>
        file !== independentGraphTheory &&
        !checked.has(file) &&
        retiredToolingLanguage(file) === language &&
        !prefixes.some((prefix) => file.startsWith(prefix)),
    )
    .sort(comparePaths);
}

const ledger = parseLedger(readFileSync(path.join(repoRoot, ledgerPath), "utf8"));

void test("every Python, Lean, MoonBit and .mjs tooling file is listed for retirement", () => {
  const listing = git(["ls-files", "-z"]);
  assert.equal(listing.status, 0, "git ls-files must succeed");
  const files = listing.stdout.split("\0").filter((file) => file.length > 0);
  for (const language of languages) {
    const tracked = retiringFiles(ledger, language, files);
    const listed = ledger.retiring[language];
    assert.deepEqual(
      [...listed].sort(comparePaths),
      listed,
      `retiring.${language} must stay sorted so the ledger diffs cleanly`,
    );
    const unlisted = tracked.filter((file) => !listed.includes(file));
    assert.deepEqual(
      unlisted,
      [],
      `.${language} is retired (#8840): ${replacement[language]} of adding these files`,
    );
    const stale = listed.filter((file) => !tracked.includes(file));
    assert.deepEqual(
      stale,
      [],
      `retiring.${language} lists files that are gone; delete their ${ledgerPath} entries`,
    );
  }
});

void test("pinned names the retiring files another file holds in place", () => {
  const paths = ledger.pinned.map((entry) => entry.path);
  assert.deepEqual([...new Set(paths)].sort(comparePaths), paths, "pinned is sorted and unique");
  const retiring = new Set(languages.flatMap((language) => ledger.retiring[language]));
  assert.deepEqual(
    paths.filter((file) => !retiring.has(file)),
    [],
    "pinned only annotates files that still wait for their port",
  );
  for (const { path: file, by } of ledger.pinned) {
    const holder = readFileSync(path.join(repoRoot, by), "utf8");
    const mentions = holder.split(path.posix.basename(file)).length - 1;
    assert.notEqual(mentions, 0, `${by} no longer names ${file}; correct its pinned entry`);
  }
  const enforced = readFileSync(path.join(repoRoot, byteCustody), "utf8")
    .split("\n")
    .map((line) => line.split("\t"))
    .flatMap(([file = "", , custody]) => (custody === "enforced" ? [file] : []));
  // A pinned source cannot change the specifiers it imports either.
  const held = enforced.flatMap((file) =>
    /\.[cm]?[jt]s$/u.test(file) ? [file, ...relativeModules(file)] : [],
  );
  assert.deepEqual(
    held.filter((file) => retiring.has(file) && !paths.includes(file)),
    [],
    "an enforced byte-custody row pins its retiring file and the retiring files it imports",
  );
  const host = "editors/vscode/test/suite";
  const loaded = readdirSync(path.join(repoRoot, host)).flatMap((name) =>
    name.endsWith(".cjs") ? relativeModules(`${host}/${name}`) : [],
  );
  assert.deepEqual(
    loaded.filter((file) => retiring.has(file) && !paths.includes(file)),
    [],
    "the VS Code extension host loads these retiring files",
  );
});

void test("the tests project only shrinks its list of unchecked files", (t) => {
  const listed = untypedTests(readFileSync(path.join(repoRoot, testsProject), "utf8"));
  const missing = listed.filter((file) => !existsSync(path.join(repoRoot, "tests", file)));
  assert.deepEqual(missing, [], `${testsProject} excludes files that are gone`);
  const base = comparisonBase(t);
  if (base === undefined) return;
  const before = git(["show", `${base}:${testsProject}`]);
  assert.equal(before.status, 0, `git show must read ${testsProject} at the comparison base`);
  const known = new Set(untypedTests(before.stdout));
  assert.deepEqual(
    listed.filter((file) => !known.has(file)),
    [],
    `type these files instead of excluding them from ${testsProject}`,
  );
});

void test("the retirement ledger never accepts a file the comparison base lacks", (t) => {
  const base = comparisonBase(t);
  if (base === undefined) return;
  for (const language of languages) {
    const listed = ledger.retiring[language];
    if (listed.length === 0) continue;
    // Only the listed paths are read, so the output stays small on a large tree.
    const baseTree = git(["ls-tree", "-r", "-z", "--name-only", base, "--", ...listed]);
    assert.equal(baseTree.status, 0, "git ls-tree must read the comparison base");
    const baseFiles = new Set(baseTree.stdout.split("\0"));
    const added = listed.filter((file) => !baseFiles.has(file));
    assert.deepEqual(
      added,
      [],
      `retiring.${language} only shrinks: ${replacement[language]} of adding or moving these files`,
    );
  }
});
