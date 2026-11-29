import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  authenticateComponentIntersectionLayoutPhysical,
  beforeComponentIntersectionLayoutSource,
  componentIntersectionLayoutSourceRecord,
} from "../../tools/support/compat/content-mapper/component-intersection-layout-transition.ts";
import {
  beforeComponentIntersectionSource,
  componentIntersectionSourceRecords,
} from "../../tools/support/compat/content-mapper/component-intersection-source-transition.ts";

const record = componentIntersectionLayoutSourceRecord();

void test("the complete physical layout restores the six exact original source images", () => {
  authenticateComponentIntersectionLayoutPhysical();
  assert.equal(record.files.length, 6);
  assert.equal(record.physicalDependencies.length, 6);
  for (const entry of record.files) {
    const actual = fs.readFileSync(new URL(`../../${entry.path}`, import.meta.url), "utf8");
    assert.equal(actual, entry.after.wholeUtf8);
    assert.equal(
      beforeComponentIntersectionLayoutSource(entry.path, actual),
      entry.before.wholeUtf8,
    );
    let expected = entry.before.wholeUtf8;
    for (const previous of componentIntersectionSourceRecords()) {
      const file = previous.files.find((file) => file.path === entry.path);
      if (file && expected === file.after.wholeUtf8) expected = file.before.wholeUtf8;
    }
    assert.equal(beforeComponentIntersectionSource(entry.path, actual), expected);
  }
});

void test("foreign, duplicate, missing, stale and extra-byte source cannot acquire layout credit", () => {
  for (const entry of record.files) {
    for (const changed of [
      entry.after.wholeUtf8 + "\n",
      entry.after.wholeUtf8 + entry.after.wholeUtf8,
      entry.after.wholeUtf8.replace(entry.hunks[0]!.after, ""),
      entry.before.wholeUtf8,
      "foreign source",
    ]) {
      assert.notEqual(changed, entry.after.wholeUtf8);
      assert.equal(beforeComponentIntersectionLayoutSource(entry.path, changed), changed);
    }
    assert.equal(
      beforeComponentIntersectionLayoutSource("foreign.rs", entry.after.wholeUtf8),
      entry.after.wholeUtf8,
    );
  }
});

void test("missing, stale, extra, directory and symlink owners refuse across the whole dependency cone", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-intersection-layout-"));
  const root = pathToFileURL(temporary + path.sep);
  const entries = [...record.files, ...record.physicalDependencies];
  try {
    for (const entry of entries) {
      const target = path.join(temporary, entry.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.after.wholeUtf8);
    }
    authenticateComponentIntersectionLayoutPhysical(root);
    for (const entry of entries) {
      const target = path.join(temporary, entry.path);
      for (const changed of ["foreign source", entry.after.wholeUtf8 + "\n"]) {
        fs.writeFileSync(target, changed);
        assert.throws(() => authenticateComponentIntersectionLayoutPhysical(root), entry.path);
      }
      fs.unlinkSync(target);
      assert.throws(() => authenticateComponentIntersectionLayoutPhysical(root), entry.path);
      fs.mkdirSync(target);
      assert.throws(() => authenticateComponentIntersectionLayoutPhysical(root), entry.path);
      fs.rmdirSync(target);
      const backup = target + ".real";
      fs.writeFileSync(backup, entry.after.wholeUtf8);
      fs.symlinkSync(backup, target);
      assert.throws(() => authenticateComponentIntersectionLayoutPhysical(root), entry.path);
      fs.unlinkSync(target);
      fs.renameSync(backup, target);
      authenticateComponentIntersectionLayoutPhysical(root);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

void test("observation cannot mutate the cached layout authority", () => {
  const view = componentIntersectionLayoutSourceRecord();
  view.files.length = 0;
  view.physicalDependencies.length = 0;
  assert.equal(componentIntersectionLayoutSourceRecord().files.length, 6);
  assert.equal(componentIntersectionLayoutSourceRecord().physicalDependencies.length, 6);
  authenticateComponentIntersectionLayoutPhysical();
});
