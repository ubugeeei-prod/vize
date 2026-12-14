import assert from "node:assert/strict";
import fs from "node:fs";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { test, type TestContext } from "node:test";
import {
  fetchFixture,
  inspectFixture,
  type PinnedFixture,
} from "../../tools/support/compat/fixtures/fixture-fetch.ts";
import { git, initializeUpstream } from "./support/fixture-fetch-test.ts";

function rawFixture(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vize-fixture-raw-bytes-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = path.join(root, "checkout");
  initializeUpstream(checkout);
  const files = ["plain.json", "raw/[x], 雪\trow\nsample.json"];
  const raw = Buffer.from('{\n  "first": 1,\r\n  "second": 2\n}\n');
  writeFileSync(path.join(checkout, ".gitattributes"), "*.json text eol=lf\n");
  git(checkout, ["add", ".gitattributes"]);
  for (const file of files) {
    const target = path.join(checkout, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, raw);
    // Reproduce an upstream blob committed before its text attributes existed.
    const blob = git(checkout, ["hash-object", "-w", "--no-filters", "--", file]);
    git(checkout, ["update-index", "--add", "--cacheinfo", "100644", blob, file]);
  }
  git(checkout, ["commit", "-qm", "Pinned authored mixed-line-ending blobs"]);
  const revision = git(checkout, ["rev-parse", "HEAD"]);
  // Force Git to recheck bytes instead of trusting checkout's stat cache.
  for (const file of files) utimesSync(path.join(checkout, file), 1, 1);
  assert.notEqual(git(checkout, ["status", "--porcelain=v1"]), "");
  const fixture: PinnedFixture = {
    id: "raw",
    aliases: ["raw"],
    fixturePath: "checkout",
    repository: checkout,
    revision,
    source: "owned regression fixture",
  };
  return { root, checkout, fixture, files, raw };
}

void test("Git text-attribute false dirtiness preserves exact pinned bytes and index", async (t) => {
  const { root, checkout, fixture, files, raw } = rawFixture(t);
  const index = git(checkout, ["ls-files", "--stage", "-z"]);
  const flags = git(checkout, ["ls-files", "-v", "-z"]);
  assert.equal(inspectFixture(root, fixture).state, "current");
  assert.equal((await fetchFixture(root, fixture)).state, "current");
  assert.equal(git(checkout, ["ls-files", "--stage", "-z"]), index);
  assert.equal(git(checkout, ["ls-files", "-v", "-z"]), flags);
  assert.notEqual(git(checkout, ["status", "--porcelain=v1"]), "");
  for (const file of files) assert.deepEqual(readFileSync(path.join(checkout, file)), raw);
});

void test("a real byte edit remains foreign and fetch preserves it", async (t) => {
  const { root, checkout, fixture } = rawFixture(t);
  const file = path.join(checkout, "plain.json");
  appendFileSync(file, "authored local edit\n");
  const edited = readFileSync(file);
  assert.equal(inspectFixture(root, fixture).state, "foreign");
  assert.equal((await fetchFixture(root, fixture)).state, "foreign");
  assert.deepEqual(readFileSync(file), edited);
});

void test("an edit during validation is refused even when the porcelain rows stay identical", async (t) => {
  const { root, checkout, fixture, files } = rawFixture(t);
  const first = path.join(checkout, files[0]!);
  const second = path.join(checkout, files[1]!);
  const status = git(checkout, ["status", "--porcelain=v1", "--untracked-files=all", "-z"]);
  const original = fs.lstatSync;
  let edited = false;
  const wrapped = ((...args: Parameters<typeof original>) => {
    const result = Reflect.apply(original, fs, args);
    if (args[0] === second && !edited) {
      appendFileSync(first, "edit after the first file was read\n");
      edited = true;
    }
    return result;
  }) as typeof original;
  const mocked = t.mock.method(fs, "lstatSync", wrapped);
  syncBuiltinESMExports();
  try {
    assert.equal(inspectFixture(root, fixture).state, "foreign");
    assert.ok(edited, "the write occurs between the two files' validation");
  } finally {
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(git(checkout, ["status", "--porcelain=v1", "--untracked-files=all", "-z"]), status);
  const bytes = readFileSync(first);
  assert.equal((await fetchFixture(root, fixture)).state, "foreign");
  assert.deepEqual(readFileSync(first), bytes);
});

void test("staged work, untracked files and deletions remain foreign beside false dirtiness", async (t) => {
  for (const kind of ["staged", "untracked", "deleted"]) {
    const { root, checkout, fixture } = rawFixture(t);
    const file = path.join(checkout, "plain.json");
    if (kind === "staged") {
      appendFileSync(file, "edit\n");
      git(checkout, ["add", "plain.json"]);
    }
    if (kind === "untracked") writeFileSync(path.join(checkout, "local.txt"), "local work\n");
    if (kind === "deleted") unlinkSync(file);
    assert.equal(inspectFixture(root, fixture).state, "foreign", kind);
    assert.equal((await fetchFixture(root, fixture)).state, "foreign", kind);
  }
});

void test(
  "mode and symlink replacements cannot qualify by matching contents",
  { skip: process.platform === "win32" },
  async (t) => {
    for (const kind of ["mode", "symlink"]) {
      const { root, checkout, fixture, raw } = rawFixture(t);
      const file = path.join(checkout, "plain.json");
      if (kind === "mode") chmodSync(file, 0o755);
      else {
        const outside = path.join(root, "outside.json");
        writeFileSync(outside, raw);
        unlinkSync(file);
        symlinkSync(outside, file);
      }
      assert.equal(inspectFixture(root, fixture).state, "foreign", kind);
      assert.equal((await fetchFixture(root, fixture)).state, "foreign", kind);
    }
  },
);
