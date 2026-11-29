import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  authenticateLandedHandlerCompatibility,
  authenticateLandedHandlerCompositionPhysical,
  beforeLandedHandlerComposition,
  landedHandlerCompositionSourceRecord,
} from "../../tools/support/compat/content-mapper/landed-handler-composition.ts";
import {
  actualConstructorWitnessSourceRecord,
  authenticateActualConstructorWitnessPhysical,
  beforeActualConstructorWitness,
} from "../../tools/support/compat/content-mapper/actual-constructor-witness-transition.ts";
import { authenticateGenericBoundFactoryPhysical } from "../../tools/support/compat/content-mapper/generic-bound-factory-transition.ts";
import { authenticateBoundConstructorContextPhysical } from "../../tools/support/compat/content-mapper/bound-constructor-context-transition.ts";

const root = new URL("../../", import.meta.url);
const record = landedHandlerCompositionSourceRecord();
const witness = actualConstructorWitnessSourceRecord();
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

void test("complete landed functional composition inverses exactly without native credit", () => {
  authenticateLandedHandlerCompositionPhysical();
  authenticateActualConstructorWitnessPhysical();
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  for (const entry of record.files) {
    const actual = fs.readFileSync(new URL(entry.path, root), "utf8");
    assert.equal(actual, entry.after.wholeUtf8);
    assert.equal(beforeLandedHandlerComposition(entry.path, actual), entry.before.wholeUtf8);
    assert.equal(beforeLandedHandlerComposition("foreign.rs", actual), actual);
    for (const changed of [
      "foreign",
      actual + "\n",
      actual + actual,
      entry.before.wholeUtf8,
      ...entry.hunks.flatMap((hunk) => [
        actual.replace(hunk.after, ""),
        actual.replace(hunk.after, () => hunk.before),
      ]),
    ])
      assert.equal(beforeLandedHandlerComposition(entry.path, changed), changed);
  }
  for (const entry of record.preservedSourceRecords)
    assert.equal(sha(fs.readFileSync(new URL(entry.path, root), "utf8")), entry.sha256);
  assert.match(record.files[1]!.after.wholeUtf8, /isolate_incomplete_handler/u);
  assert.match(record.files[2]!.after.wholeUtf8, /repaired_values::record/u);
  const helper = (text: string) =>
    text.match(/pub\(crate\) fn guarded_callback_reads\([\s\S]*?\n\}\n/u)![0];
  assert.equal(helper(record.files[1]!.before.wholeUtf8), helper(record.files[2]!.after.wholeUtf8));
  landedHandlerCompositionSourceRecord().files.length = 0;
  assert.equal(landedHandlerCompositionSourceRecord().files.length, 3);
});

void test("same-directory three-owner custody rejects mixed, missing, stale and foreign cones", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-landed-handler-composition-"));
  const temporary = pathToFileURL(directory + path.sep);
  const write = (name: string, text: string) => {
    const target = path.join(directory, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  const oldPhysical = [...witness.files, ...witness.physicalDependencies];
  const selected = witness.files[1]!;
  const oldGuards = () => {
    authenticateActualConstructorWitnessPhysical(temporary);
    authenticateGenericBoundFactoryPhysical(temporary);
    authenticateBoundConstructorContextPhysical(temporary);
  };
  const refuse = () => {
    assert.throws(() => authenticateLandedHandlerCompositionPhysical(temporary));
    assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
    assert.throws(() => authenticateGenericBoundFactoryPhysical(temporary));
    assert.throws(() => authenticateBoundConstructorContextPhysical(temporary));
    assert.throws(() =>
      beforeActualConstructorWitness(selected.path, selected.after.wholeUtf8, temporary),
    );
    for (const entry of record.files)
      assert.throws(() =>
        beforeLandedHandlerComposition(entry.path, entry.after.wholeUtf8, temporary),
      );
  };
  try {
    for (const entry of oldPhysical) write(entry.path, entry.after.wholeUtf8);
    oldGuards(); // The original eight-owner synthetic cone needs no new dependency files.
    for (const entry of record.files) write(entry.path, entry.before.wholeUtf8);
    authenticateLandedHandlerCompatibility(temporary);
    oldGuards(); // The exact complete pre-composition checkout remains admissible.
    assert.throws(() => authenticateLandedHandlerCompositionPhysical(temporary));
    for (const entry of record.files) write(entry.path, entry.after.wholeUtf8);
    authenticateLandedHandlerCompositionPhysical(temporary);
    oldGuards();
    for (const entry of record.files) {
      const target = path.join(directory, entry.path);
      const mutations = [
        "foreign",
        entry.before.wholeUtf8,
        entry.after.wholeUtf8 + "\n",
        entry.after.wholeUtf8 + entry.after.wholeUtf8,
        ...entry.hunks.flatMap((hunk) => [
          entry.after.wholeUtf8.replace(hunk.after, ""),
          entry.after.wholeUtf8.replace(hunk.after, () => hunk.before),
        ]),
      ];
      for (const text of mutations) {
        fs.writeFileSync(target, text);
        refuse();
      }
      fs.unlinkSync(target);
      refuse();
      fs.mkdirSync(target);
      refuse();
      fs.rmdirSync(target);
      const backup = target + ".real";
      fs.writeFileSync(backup, entry.after.wholeUtf8);
      fs.symlinkSync(backup, target);
      refuse();
      fs.unlinkSync(target);
      fs.renameSync(backup, target);
      authenticateLandedHandlerCompositionPhysical(temporary);
      oldGuards();
    }
    const unrelated = oldPhysical[1]!;
    write(unrelated.path, "foreign");
    authenticateLandedHandlerCompositionPhysical(temporary);
    assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function rustInventory(text: string) {
  const declaration = text.match(/const PATHS: \[&str; (\d+)\] = \[([\s\S]*?)\];/u)!;
  assert.ok(declaration);
  assert.equal(Number(declaration[1]), record.files.length);
  assert.deepEqual(
    [...declaration[2]!.matchAll(/"([^"]+)"/gu)].map((match) => match[1]),
    record.files.map((entry) => entry.path),
  );
}
void test("Node and Rust retain the identical complete three-owner inventory and record", () => {
  const source = fs.readFileSync(
    new URL(
      "crates/vize_canon/tests/empty_vue_star_exports/membership/constructor_without_args/payload_update/landed_handler_composition.rs",
      root,
    ),
    "utf8",
  );
  rustInventory(source);
  assert.match(
    source,
    new RegExp(
      sha(
        fs.readFileSync(
          new URL("tests/_fixtures/tooling/landed-handler-composition-source.json", root),
          "utf8",
        ),
      ),
      "u",
    ),
  );
  const first = JSON.stringify(record.files[0]!.path);
  const second = JSON.stringify(record.files[1]!.path);
  for (const changed of [
    source.replace("const PATHS: [&str; 3]", "const PATHS: [&str; 2]"),
    source.replace(first + ",", ""),
    source.replace(second, first),
    source.replace(first, '"foreign.rs"'),
    source
      .replace(first, '"__placeholder__"')
      .replace(second, first)
      .replace('"__placeholder__"', second),
  ])
    assert.throws(() => rustInventory(changed));
});
