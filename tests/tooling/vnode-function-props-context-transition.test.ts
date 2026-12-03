import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import {
  beforeVNodeFunctionPropsContext,
  beforeVNodeFunctionPropsContextIn,
} from "../../tools/support/compat/content-mapper/vnode-function-props-context-transition.ts";
import {
  beforeVNodeFunctionProps,
  beforeVNodeFunctionPropsIn,
} from "../../tools/support/compat/content-mapper/vnode-function-props-transition.ts";
import { beforeComponentListenerKeysIn } from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";
import { beforeVNodeExplicitResolver } from "../../tools/support/compat/content-mapper/vnode-explicit-resolver-transition.ts";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
const recordPath = "tests/_fixtures/tooling/vnode-function-props-context/source-transition.json";
const record = asRecord(parseJson(read(recordPath)));
const files = asArray(record.files).map((value) => asRecord(value));
const preambles = asArray(record.compiledPreambles).map((value) => asRecord(value));
const oldPath = "tests/_fixtures/tooling/vnode-function-props/source-transition.json";
const old = asRecord(parseJson(read(oldPath)));

function afterImage(entry: Record<string, unknown>): string {
  let text = read(asString(entry.beforeImage));
  for (const value of asArray(entry.hunks)) {
    const hunk = asRecord(value),
      before = asString(hunk.before);
    assert.equal(text.split(before).length, 2);
    text = text.replace(before, () => asString(hunk.after));
  }
  assert.deepEqual(identity(text), entry.after);
  return text;
}

test("the context record preserves the original record and all seven historical images", () => {
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.sourceRevision, "7fb0c2b7ef1b17e04e5afc2e0ee9f4ccef3a9ab8");
  assert.equal(record.predecessorSourceRevision, "6ff43f08eaf31d63273e5160ba70c12e64d1e7af");
  assert.equal(
    identity(read(oldPath)).sha256,
    "303c1cf28eca7d551adcf888db8d30734924d1ef4bca3272de9e0bad191aa952",
  );
  const images = asArray(record.historicalBeforeImages).map((value) => asRecord(value));
  assert.equal(images.length, 7);
  assert.equal(new Set(images.map((row) => asString(row.path))).size, 7);
  for (const row of images)
    assert.deepEqual(identity(read(asString(row.path))), { bytes: row.bytes, sha256: row.sha256 });
});

test("all ten physical sources restore the complete exact initial callable predecessor", () => {
  assert.equal(files.length, 10);
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeExplicitResolver(file, read(file)),
      previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after, file);
    assert.deepEqual(identity(previous), row.before, file);
    assert.equal(afterImage(row), current, `${file} forward image`);
    assert.equal(beforeVNodeFunctionPropsContext(file, current), previous, `${file} full inverse`);
    assert.equal(beforeVNodeFunctionPropsContext(file, previous), previous, `${file} idempotent`);
  }
});

test("unknown bytes missing and duplicate hunks and foreign source paths remain unrecognized", () => {
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeExplicitResolver(file, read(file)),
      first = asRecord(asArray(row.hunks)[0]),
      hunk = asString(first.after);
    assert.equal(current.split(hunk).length, 2);
    for (const unknown of [
      current + "\n// unknown successor\n",
      "!" + current.slice(1),
      current.replace(hunk, ""),
      current.replace(hunk, hunk + hunk),
      current.replace(hunk, hunk + " "),
    ])
      assert.equal(beforeVNodeFunctionPropsContext(file, unknown), unknown, file);
    assert.equal(beforeVNodeFunctionPropsContext(`foreign/${file}`, current), current);
  }
});

test("the new prefix peels before every original source custody assertion", () => {
  for (const value of asArray(old.files)) {
    const entry = asRecord(value),
      file = asString(entry.path),
      previous = read(asString(entry.beforeImage));
    assert.equal(beforeVNodeFunctionProps(file, read(file)), previous, file);
  }
});

test("the two complete pure source preambles invert through both historical layers", () => {
  assert.equal(preambles.length, 2);
  const listener = asRecord(
    parseJson(read("tests/_fixtures/tooling/component-listener-keys.json")),
  );
  for (const row of preambles) {
    const previous = read(asString(row.beforeImage)),
      current = afterImage(row);
    assert.deepEqual(identity(previous), row.before);
    assert.equal(beforeVNodeFunctionPropsContextIn(current), previous);
    assert.equal(beforeVNodeFunctionPropsContextIn(previous), previous);
    const predecessor = asArray(old.compiledPreambles)
      .map((value) => asRecord(value))
      .find((entry) => entry.path === row.path);
    assert.ok(predecessor);
    assert.deepEqual(row.before, predecessor.after);
    const original = read(asString(predecessor.beforeImage));
    assert.equal(beforeVNodeFunctionPropsIn(current), original);
    const ancient = asArray(listener.compiledPreambles)
      .map((value) => asRecord(value))
      .find((entry) => entry.path === row.path);
    assert.ok(ancient);
    assert.deepEqual(identity(beforeComponentListenerKeysIn(current)), ancient.before);
    for (const unknown of [current + "\n", "!" + current.slice(1)])
      assert.equal(beforeVNodeFunctionPropsContextIn(unknown), unknown);
  }
});

test("owning concat source and every included fragment authenticate the pure images", () => {
  const composition = asRecord(record.preambleComposition),
    root = asString(composition.root),
    fragments = asArray(composition.fragments).map((value) => asString(value)),
    closure = asArray(composition.closure).map((value) => asRecord(value));
  assert.equal(closure.length, 22);
  for (const row of closure) {
    const file = asString(row.path);
    assert.deepEqual(identity(beforeVNodeExplicitResolver(file, read(file))), row.after);
  }
  const owner = closure.find((row) => row.path === composition.owner);
  assert.ok(owner);
  assert.deepEqual(owner.before, owner.after, "owning macro source is unchanged");
  for (const [index, entry] of preambles.entries()) {
    const current = fragments
      .map((fragment) =>
        fragment === "<newline>"
          ? "\n"
          : fragment === "<props-fallback>"
            ? index === 1
              ? ""
              : read(`${root}/declarations/props-fallback.d.ts.txt`)
            : (() => {
                const file = path.posix.normalize(`${root}/${fragment}`);
                return beforeVNodeExplicitResolver(file, read(file));
              })(),
      )
      .join("");
    assert.deepEqual(identity(current), entry.after, "complete source concat only");
    assert.equal(current, afterImage(entry));
  }
});

test("context and listener predicates remain byte-identical to the initial callable source", () => {
  const entry = files[0]!,
    before = read(asString(entry.beforeImage)),
    after = read(asString(entry.path));
  for (const name of [
    "$ComponentEvents",
    "$ComponentListenerKeys",
    "$IsLibraryGenericExport",
    "$PropsResolver",
    "$ResolvedContextProps",
    "$PropChecker",
  ]) {
    const declaration = (text: string) => {
      const rows = text
        .split("\n")
        .filter(
          (line) =>
            line.startsWith(`export type ${name}<`) || line.startsWith(`export type ${name} =`),
        );
      assert.equal(rows.length, 1, name);
      return rows[0];
    };
    assert.equal(declaration(after), declaration(before), name);
  }
});
