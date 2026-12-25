import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  materializeReferenceTree,
  referenceDirectory,
} from "../../linter/adapters/oxlint/scripts/n8n-reference-tree.ts";
import { referenceSource } from "../../linter/adapters/oxlint/scripts/n8n-reference-source.mjs";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, timeout: 120_000 });
function temporary(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-reference-tree-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function project(t: TestContext, files: readonly string[]): string {
  const root = temporary(t);
  git(root, "init", "--quiet");
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file);
  }
  git(root, "add", ".");
  git(
    root,
    "-c",
    "user.name=Reference Control",
    "-c",
    "user.email=reference@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "reference tree control",
  );
  return root;
}

await test("the immutable reference uses its historical directory and preserves every Git blob", async (t) => {
  assert.equal(referenceDirectory, "npm/oxlint/");
  const exists = spawnSync("git", ["cat-file", "-e", `${referenceSource.head}^{commit}`], {
    cwd: repository,
  });
  assert.equal(exists.error, undefined);
  assert.equal(exists.signal, null);
  if (exists.status !== 0) git(repository, "fetch", "--depth=1", "origin", referenceSource.head);
  assert.equal(
    git(repository, "rev-parse", `${referenceSource.head}^{tree}`).toString().trim(),
    referenceSource.tree,
  );
  const root = temporary(t);
  const entries = await materializeReferenceTree(repository, root, referenceSource.head);
  const expected = git(
    repository,
    "ls-tree",
    "-r",
    "--name-only",
    referenceSource.head,
    "--",
    referenceDirectory,
  )
    .toString()
    .trim()
    .split("\n");
  assert.deepEqual(
    entries.map(({ filename }) => filename),
    expected,
  );
  for (const entry of entries) {
    const original = git(repository, "show", `${referenceSource.head}:${entry.filename}`);
    const physical = path.join(root, entry.filename.slice(referenceDirectory.length));
    assert.ok(fs.readFileSync(physical).equals(original), entry.filename);
    assert.equal(entry.bytes, original.length);
    assert.equal(entry.sha256, createHash("sha256").update(original).digest("hex"));
    assert.equal(Boolean(fs.statSync(physical).mode & 0o111), entry.mode === "100755");
  }
  const metadata = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(metadata.name, "oxlint-plugin-vize");
  assert.equal(metadata.version, "0.435.0");
  assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
});

await test("an empty historical directory fails before any package build can start", async (t) => {
  const source = project(t, ["linter/adapters/oxlint/package.json"]);
  const root = temporary(t);
  await assert.rejects(materializeReferenceTree(source, root, "HEAD"), /source must not be empty/);
  assert.deepEqual(fs.readdirSync(root), []);
});

await test("a partial historical package cannot supply reference build evidence", async (t) => {
  const source = project(t, ["npm/oxlint/package.json"]);
  const root = temporary(t);
  await assert.rejects(materializeReferenceTree(source, root, "HEAD"), /include vite\.config\.ts/);
  assert.equal(fs.existsSync(path.join(root, "dist")), false);
});
