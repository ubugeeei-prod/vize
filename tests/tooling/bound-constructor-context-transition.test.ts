import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import {
  authenticateBoundConstructorContextPhysical,
  beforeBoundConstructorContext,
  boundConstructorContextSourceRecord,
} from "../../tools/support/compat/content-mapper/bound-constructor-context-transition.ts";

import { beforeGenericBoundFactory } from "../../tools/support/compat/content-mapper/generic-bound-factory-transition.ts";

const record = boundConstructorContextSourceRecord();
void test("the exact two physical context owners restore unchanged emitter strings and source images", () => {
  authenticateBoundConstructorContextPhysical();
  for (const entry of record.files) {
    const actual = beforeGenericBoundFactory(
      entry.path,
      fs.readFileSync(new URL(`../../${entry.path}`, import.meta.url), "utf8"),
    );
    assert.equal(actual, entry.after.wholeUtf8);
    assert.equal(beforeBoundConstructorContext(entry.path, actual), entry.before.wholeUtf8);
    assert.deepEqual(
      actual.match(/"(?:[^"\\]|\\.)*"/gu),
      entry.before.wholeUtf8.match(/"(?:[^"\\]|\\.)*"/gu),
    );
    for (const changed of [
      actual + "\n",
      actual + actual,
      actual.replace(entry.hunks[0]!.after, ""),
      entry.before.wholeUtf8,
      "foreign",
    ])
      assert.equal(beforeBoundConstructorContext(entry.path, changed), changed);
    assert.equal(beforeBoundConstructorContext("foreign.rs", actual), actual);
  }
  const bound = record.files[1]!.after.wholeUtf8;
  for (const field of [
    "let prop_key = ctx.prop_key;",
    "let raw_key = ctx.raw_prop_key;",
    "let hoisted = ctx.hoist_shared_preamble;",
  ])
    assert.equal(bound.split(field).length, 2);
});

void test("missing, foreign, extra and symlink physical owners cannot use frozen fallback bytes", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-bound-context-"));
  const root = pathToFileURL(directory + path.sep);
  try {
    for (const entry of record.files) {
      const target = path.join(directory, entry.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.after.wholeUtf8);
    }
    authenticateBoundConstructorContextPhysical(root);
    for (const entry of record.files) {
      const target = path.join(directory, entry.path);
      for (const value of ["foreign", entry.after.wholeUtf8 + "\n", entry.before.wholeUtf8]) {
        fs.writeFileSync(target, value);
        assert.throws(() => authenticateBoundConstructorContextPhysical(root));
      }
      fs.unlinkSync(target);
      assert.throws(() => authenticateBoundConstructorContextPhysical(root));
      const backup = target + ".real";
      fs.writeFileSync(backup, entry.after.wholeUtf8);
      fs.symlinkSync(backup, target);
      assert.throws(() => authenticateBoundConstructorContextPhysical(root));
      fs.unlinkSync(target);
      fs.renameSync(backup, target);
      authenticateBoundConstructorContextPhysical(root);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("an observer cannot change the cached context custody authority", () => {
  boundConstructorContextSourceRecord().files.length = 0;
  assert.equal(boundConstructorContextSourceRecord().files.length, 2);
  authenticateBoundConstructorContextPhysical();
});
