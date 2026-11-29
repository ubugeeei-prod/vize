import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  actualConstructorWitnessSourceRecord,
  authenticateActualConstructorWitnessPhysical,
  beforeActualConstructorWitness,
} from "../../tools/support/compat/content-mapper/actual-constructor-witness-transition.ts";
import {
  authenticateGenericBoundFactoryPhysical,
  beforeGenericBoundFactory,
  genericBoundFactorySourceRecord,
} from "../../tools/support/compat/content-mapper/generic-bound-factory-transition.ts";
import { authenticateBoundConstructorContextPhysical } from "../../tools/support/compat/content-mapper/bound-constructor-context-transition.ts";
import { beforeLandedHandlerComposition } from "../../tools/support/compat/content-mapper/landed-handler-composition.ts";

const record = actualConstructorWitnessSourceRecord();
const physical = [...record.files, ...record.physicalDependencies];
const root = new URL("../../", import.meta.url);
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

void test("six exact source images restore while two new modules remain honest dependencies", () => {
  authenticateActualConstructorWitnessPhysical();
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.files.length, 6);
  assert.equal(record.physicalDependencies.length, 2);
  for (const entry of record.files) {
    const actual = beforeLandedHandlerComposition(
      entry.path,
      fs.readFileSync(new URL(entry.path, root), "utf8"),
      root,
    );
    assert.equal(actual, entry.after.wholeUtf8);
    assert.equal(beforeActualConstructorWitness(entry.path, actual), entry.before.wholeUtf8);
    assert.equal(beforeActualConstructorWitness("foreign.rs", actual), actual);
    for (const changed of [
      actual + "\n",
      actual + actual,
      entry.before.wholeUtf8,
      "foreign",
      ...entry.hunks.flatMap((hunk) => [
        actual.replace(hunk.after, ""),
        actual.replace(hunk.after, () => hunk.before),
      ]),
    ])
      assert.equal(beforeActualConstructorWitness(entry.path, changed), changed);
  }
  for (const entry of record.physicalDependencies) {
    assert.equal(entry.introduced, true);
    assert.equal("before" in entry, false);
    assert.equal(
      beforeActualConstructorWitness(entry.path, entry.after.wholeUtf8),
      entry.after.wholeUtf8,
    );
  }
  assert.equal(record.files[0]!.beforeSourceRevision, "a2eef55c2e3638a1c40c97d3d382b5c44ee97601");
  assert.match(
    record.files[0]!.before.wholeUtf8,
    /pub\(crate\) use native_props::\{binds_dom_property, dom_property_key, push_dom_element_lookup\};/u,
  );
});

void test("every physical owner refuses foreign, old, missing, extra, directory and symlink images", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-actual-constructor-witness-"));
  const temporary = pathToFileURL(directory + path.sep);
  try {
    for (const entry of physical) {
      const target = path.join(directory, entry.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, entry.after.wholeUtf8);
    }
    authenticateActualConstructorWitnessPhysical(temporary);
    authenticateGenericBoundFactoryPhysical(temporary);
    authenticateBoundConstructorContextPhysical(temporary);
    for (const entry of physical) {
      const target = path.join(directory, entry.path);
      const previous = record.files.find((item) => item.path === entry.path);
      const mutations = [
        "foreign",
        entry.after.wholeUtf8 + "\n",
        entry.after.wholeUtf8 + entry.after.wholeUtf8,
      ];
      if (previous)
        mutations.push(
          previous.before.wholeUtf8,
          ...previous.hunks.map((hunk) => entry.after.wholeUtf8.replace(hunk.after, "")),
        );
      const selected = record.files.find((item) => item.path !== entry.path)!;
      for (const image of mutations) {
        fs.writeFileSync(target, image);
        assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
        assert.throws(() => authenticateGenericBoundFactoryPhysical(temporary));
        assert.throws(() => authenticateBoundConstructorContextPhysical(temporary));
        assert.throws(() =>
          beforeActualConstructorWitness(selected.path, selected.after.wholeUtf8, temporary),
        );
      }
      fs.unlinkSync(target);
      assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
      fs.mkdirSync(target);
      assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
      fs.rmdirSync(target);
      const backup = target + ".real";
      fs.writeFileSync(backup, entry.after.wholeUtf8);
      fs.symlinkSync(backup, target);
      assert.throws(() => authenticateActualConstructorWitnessPhysical(temporary));
      fs.unlinkSync(target);
      fs.renameSync(backup, target);
      authenticateActualConstructorWitnessPhysical(temporary);
      authenticateGenericBoundFactoryPhysical(temporary);
      authenticateBoundConstructorContextPhysical(temporary);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

void test("immutable factory and context records remain raw and source normalization composes", () => {
  for (const previous of record.preservedSourceRecords)
    assert.equal(sha(fs.readFileSync(new URL(previous.path, root), "utf8")), previous.sha256);
  for (const old of genericBoundFactorySourceRecord().files) {
    const current = record.files.find((entry) => entry.path === old.path)!;
    assert.equal(current.before.wholeUtf8, old.after.wholeUtf8);
    assert.equal(
      beforeGenericBoundFactory(old.path, current.after.wholeUtf8),
      old.before.wholeUtf8,
    );
  }
  actualConstructorWitnessSourceRecord().files.length = 0;
  assert.equal(actualConstructorWitnessSourceRecord().files.length, 6);
  authenticateActualConstructorWitnessPhysical();
});

function assertRustInventory(source: string) {
  const declaration = source.match(/const PATHS: \[&str; (\d+)\] = \[([\s\S]*?)\];/u)!;
  assert.ok(declaration);
  const paths = [...declaration[2]!.matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
  assert.equal(Number(declaration[1]), physical.length);
  assert.deepEqual(
    paths,
    physical.map((entry) => entry.path),
  );
  assert.match(source, /assert_eq!\(files\.len\(\), 6\);/u);
  assert.match(source, /assert_eq!\(dependencies\.len\(\), 2\);/u);
  assert.match(source, /assert_eq!\(files\.len\(\) \+ dependencies\.len\(\), PATHS\.len\(\)\);/u);
}

void test("Node and Rust authenticate the same eight owners, count and ordering", () => {
  const source = fs.readFileSync(
    new URL(
      "crates/vize_canon/tests/empty_vue_star_exports/membership/constructor_without_args/payload_update/actual_constructor_witness.rs",
      root,
    ),
    "utf8",
  );
  assertRustInventory(source);
  assert.match(
    source,
    new RegExp(
      sha(
        fs.readFileSync(
          new URL("tests/_fixtures/tooling/actual-constructor-witness-source.json", root),
          "utf8",
        ),
      ),
      "u",
    ),
  );
  const first = JSON.stringify(physical[0]!.path);
  const second = JSON.stringify(physical[1]!.path);
  for (const changed of [
    source.replace("const PATHS: [&str; 8]", "const PATHS: [&str; 7]"),
    source.replace(first + ",", ""),
    source.replace(second, first),
    source.replace(first, '"foreign.rs"'),
    source
      .replace(first, '"__placeholder__"')
      .replace(second, first)
      .replace('"__placeholder__"', second),
  ])
    assert.throws(() => assertRustInventory(changed));
});

void test("historical factory Rust inventory still matches both immutable Node owners", () => {
  const source = fs.readFileSync(
    new URL(
      "crates/vize_canon/tests/empty_vue_star_exports/membership/constructor_without_args/payload_update/generic_bound_factory.rs",
      root,
    ),
    "utf8",
  );
  const expected = genericBoundFactorySourceRecord().files.map((entry) => entry.path);
  const verify = (text: string) => {
    const declaration = text.match(/const PATHS: \[&str; (\d+)\] = \[([\s\S]*?)\];/u)!;
    assert.ok(declaration);
    assert.equal(Number(declaration[1]), expected.length);
    assert.deepEqual(
      [...declaration[2]!.matchAll(/"([^"]+)"/gu)].map((match) => match[1]),
      expected,
    );
  };
  verify(source);
  assert.throws(() => verify(source.replace("const PATHS: [&str; 2]", "const PATHS: [&str; 1]")));
  assert.throws(() =>
    verify(source.replace(JSON.stringify(expected[1]), JSON.stringify(expected[0]))),
  );
});
