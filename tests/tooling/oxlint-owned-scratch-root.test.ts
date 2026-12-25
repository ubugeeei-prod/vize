import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { userTemporaryRoot } from "../../linter/adapters/oxlint/src/cli/owned-scratch.ts";
import {
  isEmptyOwnedScratchRoot,
  ownedScratchRootName,
} from "../../linter/adapters/oxlint/src/test-support/owned-scratch-root.ts";
import { snapshot } from "../../linter/adapters/oxlint/src/test-support/html-cli-oracles.mjs";

function workspace(t: { after(callback: () => void): void }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-owned-root-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const temporary = path.join(root, "transport");
  fs.mkdirSync(temporary);
  return { root, temporary, owned: path.join(temporary, ownedScratchRootName()) };
}

void test("the accepted name is the wrapper's own per-user root name", () => {
  assert.equal(ownedScratchRootName(), path.basename(userTemporaryRoot("vize-oxlint")));
});

void test("an empty owned root directly under TMPDIR is accepted", (t) => {
  const { root, temporary, owned } = workspace(t);
  const before = snapshot(root, temporary);
  fs.mkdirSync(owned);
  assert.equal(isEmptyOwnedScratchRoot(temporary, owned), true);
  assert.deepEqual(snapshot(root, temporary), before);
});

void test("a file left inside the owned root is still a custody change", (t) => {
  const { root, temporary, owned } = workspace(t);
  const before = snapshot(root, temporary);
  fs.mkdirSync(owned);
  fs.writeFileSync(path.join(owned, "copy.vue"), "<template />\n");
  assert.equal(isEmptyOwnedScratchRoot(temporary, owned), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
});

void test("a run directory left inside the owned root is still a custody change", (t) => {
  const { root, temporary, owned } = workspace(t);
  const before = snapshot(root, temporary);
  fs.mkdirSync(path.join(owned, "oxlint-vize-abandoned-1-x"), { recursive: true });
  assert.equal(isEmptyOwnedScratchRoot(temporary, owned), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
});

void test("other names and other users' roots are not accepted", (t) => {
  const { root, temporary } = workspace(t);
  const before = snapshot(root, temporary);
  const uid = process.getuid?.();
  const names = ["vize-oxlint-other", "vize-oxlintx", "oxlint-vize"];
  if (uid !== undefined) names.push(ownedScratchRootName(uid + 1), "vize-oxlint");
  for (const name of names) {
    const directory = path.join(temporary, name);
    fs.mkdirSync(directory);
    assert.equal(isEmptyOwnedScratchRoot(temporary, directory), false, name);
    assert.notDeepEqual(snapshot(root, temporary), before, name);
    fs.rmdirSync(directory);
  }
});

void test("the owned name outside TMPDIR or as a file or link is not accepted", (t) => {
  const { root, temporary, owned } = workspace(t);
  const before = snapshot(root, temporary);
  const nested = path.join(temporary, "nested", ownedScratchRootName());
  fs.mkdirSync(nested, { recursive: true });
  assert.equal(isEmptyOwnedScratchRoot(temporary, nested), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
  fs.rmSync(path.join(temporary, "nested"), { recursive: true });

  const beside = path.join(root, ownedScratchRootName());
  fs.mkdirSync(beside);
  assert.equal(isEmptyOwnedScratchRoot(temporary, beside), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
  fs.rmdirSync(beside);

  fs.writeFileSync(owned, "");
  assert.equal(isEmptyOwnedScratchRoot(temporary, owned), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
  fs.rmSync(owned);

  const target = path.join(root, "elsewhere");
  fs.mkdirSync(target);
  fs.symlinkSync(target, owned);
  assert.equal(isEmptyOwnedScratchRoot(temporary, owned), false);
  assert.notDeepEqual(snapshot(root, temporary), before);
});

void test("snapshots without a TMPDIR accept nothing", (t) => {
  const { root, temporary, owned } = workspace(t);
  const before = snapshot(root);
  fs.mkdirSync(owned);
  assert.equal(isEmptyOwnedScratchRoot(undefined, owned), false);
  assert.notDeepEqual(snapshot(root), before);
  assert.equal(path.dirname(owned), temporary);
});
