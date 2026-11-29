import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import {
  authenticateGenericBoundFactoryPhysical,
  beforeGenericBoundFactory,
  genericBoundFactorySourceRecord,
} from "../../tools/support/compat/content-mapper/generic-bound-factory-transition.ts";
import { beforeBoundConstructorContext } from "../../tools/support/compat/content-mapper/bound-constructor-context-transition.ts";
import { beforeActualConstructorWitness } from "../../tools/support/compat/content-mapper/actual-constructor-witness-transition.ts";

const record = genericBoundFactorySourceRecord();
void test("the actual generic factory owner restores every exact predecessor hunk", () => {
  authenticateGenericBoundFactoryPhysical();
  assert.equal(record.files.length, 2);
  for (const entry of record.files) {
    const actual = beforeActualConstructorWitness(
      entry.path,
      fs.readFileSync(new URL(`../../${entry.path}`, import.meta.url), "utf8"),
    );
    assert.equal(actual, entry.after.wholeUtf8);
    assert.equal(beforeGenericBoundFactory(entry.path, actual), entry.before.wholeUtf8);
    assert.equal(beforeGenericBoundFactory("foreign.rs", actual), actual);
    for (const changed of [
      actual + "\n",
      actual + actual,
      entry.before.wholeUtf8,
      "foreign",
      ...entry.hunks.flatMap((hunk) => [
        actual.replace(hunk.after, ""),
        actual.replace(hunk.after, hunk.before),
      ]),
    ])
      assert.equal(beforeGenericBoundFactory(entry.path, changed), changed);
  }
});

void test("missing, old, extra, foreign, directory and symlink physical factory owners are refused", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-bound-factory-"));
  const root = pathToFileURL(directory + path.sep);
  try {
    for (const entry of record.files) {
      const target = path.join(directory, entry.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.after.wholeUtf8);
    }
    authenticateGenericBoundFactoryPhysical(root);
    for (const entry of record.files) {
      const target = path.join(directory, entry.path);
      for (const value of [
        "foreign",
        entry.after.wholeUtf8 + "\n",
        entry.before.wholeUtf8,
        ...entry.hunks.map((hunk) => entry.after.wholeUtf8.replace(hunk.after, "")),
      ]) {
        fs.writeFileSync(target, value);
        assert.throws(() => authenticateGenericBoundFactoryPhysical(root));
      }
      fs.unlinkSync(target);
      assert.throws(() => authenticateGenericBoundFactoryPhysical(root));
      fs.mkdirSync(target);
      assert.throws(() => authenticateGenericBoundFactoryPhysical(root));
      fs.rmdirSync(target);
      const backup = target + ".real";
      fs.writeFileSync(backup, entry.after.wholeUtf8);
      fs.symlinkSync(backup, target);
      assert.throws(() => authenticateGenericBoundFactoryPhysical(root));
      fs.unlinkSync(target);
      fs.renameSync(backup, target);
      authenticateGenericBoundFactoryPhysical(root);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("source normalization reaches unchanged context history without changing emitter records", () => {
  const old = JSON.parse(
    fs.readFileSync(
      new URL("../_fixtures/tooling/bound-constructor-context-source.json", import.meta.url),
      "utf8",
    ),
  );
  for (const entry of record.files) {
    const predecessor = old.files.find((file: { path: string }) => file.path === entry.path);
    assert.equal(entry.before.wholeUtf8, predecessor.after.wholeUtf8);
    assert.equal(
      beforeBoundConstructorContext(entry.path, entry.after.wholeUtf8),
      predecessor.before.wholeUtf8,
    );
  }
});

void test("observers cannot mutate the cached factory custody authority", () => {
  genericBoundFactorySourceRecord().files.length = 0;
  assert.equal(genericBoundFactorySourceRecord().files.length, 2);
  authenticateGenericBoundFactoryPhysical();
});
