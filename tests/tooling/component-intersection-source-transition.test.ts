import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  beforeComponentIntersectionSource,
  componentIntersectionSourceRecords,
} from "../../tools/support/compat/content-mapper/component-intersection-source-transition.ts";

const records = componentIntersectionSourceRecords();
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

void test("five immutable source revisions restore complete predecessor images", () => {
  assert.equal(records.length, 5);
  for (const record of records) {
    assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
    for (const entry of record.files) {
      let expected = entry.before.wholeUtf8;
      // Follow the independently retained predecessor nodes in chronological
      // order; expected bytes come from those records, never from the inverse.
      const remaining = records.slice(records.indexOf(record) + 1);
      for (const predecessor of remaining) {
        const owned = predecessor.files.find((candidate) => candidate.path === entry.path);
        if (owned && expected === owned.after.wholeUtf8) expected = owned.before.wholeUtf8;
      }
      assert.equal(beforeComponentIntersectionSource(entry.path, entry.after.wholeUtf8), expected);
      assert.deepEqual(identity(entry.after.wholeUtf8), {
        bytes: entry.after.bytes,
        sha256: entry.after.sha256,
      });
    }
  }
});

void test("foreign, partial, duplicated and extra-byte images cannot acquire predecessor identity", () => {
  for (const record of records) {
    for (const entry of record.files) {
      const hunk = entry.hunks[0]!;
      for (const unknown of [
        entry.after.wholeUtf8 + "\n",
        entry.after.wholeUtf8.slice(1),
        entry.after.wholeUtf8.replace(hunk.after, () => hunk.after + hunk.after),
        entry.after.wholeUtf8.replace(hunk.after, () => "/* unapproved */" + hunk.after),
      ]) {
        assert.notEqual(unknown, entry.after.wholeUtf8);
        assert.equal(beforeComponentIntersectionSource(entry.path, unknown), unknown);
        assert.notDeepEqual(identity(unknown), identity(entry.before.wholeUtf8));
      }
      assert.equal(
        beforeComponentIntersectionSource("foreign.rs", entry.after.wholeUtf8),
        entry.after.wholeUtf8,
      );
    }
  }
});

void test("retained current export producer restores the pre-intersection source before old qualification", () => {
  const path = "crates/vize_canon/src/virtual_ts/generator/component_export.rs";
  const actual = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const first = records.at(-1)!.files.find((entry) => entry.path === path)!;
  assert.equal(beforeComponentIntersectionSource(path, actual), first.before.wholeUtf8);
});

void test("an evidence observer cannot rewrite the cached source authority", () => {
  const view = componentIntersectionSourceRecords();
  view[0]!.files.length = 0;
  assert.equal(componentIntersectionSourceRecords()[0]!.files.length, 2);
  const path = "crates/vize_canon/src/virtual_ts/generator/component_export.rs";
  const actual = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const original = records.at(-1)!.files.find((entry) => entry.path === path)!;
  assert.equal(beforeComponentIntersectionSource(path, actual), original.before.wholeUtf8);
});
