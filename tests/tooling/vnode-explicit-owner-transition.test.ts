import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import {
  beforeVNodeExplicitOwner,
  beforeVNodeExplicitOwnerIn,
} from "../../tools/support/compat/content-mapper/vnode-explicit-owner-transition.ts";
import {
  beforeVNodeExplicitResolver,
  beforeVNodeExplicitResolverIn,
} from "../../tools/support/compat/content-mapper/vnode-explicit-resolver-transition.ts";
import { beforeVNodeFunctionPropsContextIn } from "../../tools/support/compat/content-mapper/vnode-function-props-context-transition.ts";
import { beforeVNodeFunctionPropsIn } from "../../tools/support/compat/content-mapper/vnode-function-props-transition.ts";
import { beforeComponentListenerKeysIn } from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";
import { beforeVNodeFunctionPropsLeaf } from "../../tools/support/compat/content-mapper/vnode-function-props-leaf-transition.ts";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
const record = asRecord(
  parseJson(read("tests/_fixtures/tooling/vnode-explicit-owner/source-transition.json")),
);
const files = asArray(record.files).map((value) => asRecord(value));
const additions = asArray(record.additions).map((value) => asRecord(value));
const priorPath = "tests/_fixtures/tooling/vnode-explicit-resolver/source-transition.json";
const prior = asRecord(parseJson(read(priorPath)));

test("the owner record retains all twenty-nine historical images and authentic source revisions", () => {
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.sourceRevision, "3a55cd4a07ec392734bca26195736e2f4cad170f");
  assert.equal(record.predecessorSourceRevision, "3a05d2264c0b59308921adc283a7a22ebeb09d2a");
  assert.equal(record.testFirstSourceRevision, "b54f383b5b34d464e60d392666df1c5b660d721a");
  const history = asArray(record.historicalCustody).map((value) => asRecord(value));
  assert.equal(history.length, 29);
  assert.equal(new Set(history.map((row) => row.path)).size, 29);
  for (const row of history)
    assert.deepEqual(identity(read(asString(row.path))), { bytes: row.bytes, sha256: row.sha256 });
});

test("eight complete existing sources and one genuinely added test owner restore without invented images", () => {
  assert.equal(files.length, 8);
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeFunctionPropsLeaf(file, read(file)),
      previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after);
    assert.deepEqual(identity(previous), row.before);
    let forward = previous;
    for (const value of asArray(row.hunks)) {
      const hunk = asRecord(value),
        before = asString(hunk.before);
      assert.equal(forward.split(before).length, 2);
      forward = forward.replace(before, () => asString(hunk.after));
    }
    assert.equal(forward, current);
    assert.equal(beforeVNodeExplicitOwner(file, current), previous);
    assert.equal(beforeVNodeExplicitOwner(file, previous), previous);
  }
  assert.equal(additions.length, 1);
  const added = additions[0]!,
    file = asString(added.path);
  assert.equal(added.before, null);
  assert.equal(added.beforeImage, undefined, "there was no authored predecessor file");
  assert.deepEqual(identity(beforeVNodeFunctionPropsLeaf(file, read(file))), added.after);
  assert.equal(beforeVNodeExplicitOwner(file, read(file)), "", "absence transport only");
  for (const value of asArray(prior.files)) {
    const row = asRecord(value),
      file = asString(row.path);
    assert.equal(beforeVNodeExplicitResolver(file, read(file)), read(asString(row.beforeImage)));
  }
});

test("unknown bytes missing or duplicate hunks and foreign paths stay unrecognized", () => {
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeFunctionPropsLeaf(file, read(file)),
      hunk = asString(asRecord(asArray(row.hunks)[0]).after);
    for (const unknown of [
      current + "\n",
      "!" + current.slice(1),
      current.replace(hunk, ""),
      current.replace(hunk, hunk + hunk),
    ])
      assert.equal(beforeVNodeExplicitOwner(file, unknown), unknown);
    assert.equal(beforeVNodeExplicitOwner(`foreign/${file}`, current), current);
  }
  const added = additions[0]!,
    file = asString(added.path),
    current = read(file);
  for (const unknown of [current + "\n", "!" + current.slice(1), current + current])
    assert.equal(beforeVNodeExplicitOwner(file, unknown), unknown);
  assert.equal(beforeVNodeExplicitOwner(`foreign/${file}`, current), current);
});

test("pure owner concat images restore all four older complete preamble layers", () => {
  const composition = asRecord(record.preambleComposition),
    root = asString(composition.root);
  for (const value of asArray(composition.closure)) {
    const row = asRecord(value);
    assert.deepEqual(identity(read(asString(row.path))), row.after);
    if (!asString(row.path).endsWith("/component-checks.d.ts.txt"))
      assert.deepEqual(row.before, row.after);
  }
  const packs = [
    [prior, beforeVNodeExplicitResolverIn],
    [
      asRecord(
        parseJson(
          read("tests/_fixtures/tooling/vnode-function-props-context/source-transition.json"),
        ),
      ),
      beforeVNodeFunctionPropsContextIn,
    ],
    [
      asRecord(
        parseJson(read("tests/_fixtures/tooling/vnode-function-props/source-transition.json")),
      ),
      beforeVNodeFunctionPropsIn,
    ],
    [
      asRecord(parseJson(read("tests/_fixtures/tooling/component-listener-keys.json"))),
      beforeComponentListenerKeysIn,
    ],
  ] as const;
  for (const [index, value] of asArray(record.compiledPreambles).entries()) {
    const row = asRecord(value);
    const current = asArray(composition.fragments)
      .map((value) => {
        const fragment = asString(value);
        return fragment === "<newline>"
          ? "\n"
          : fragment === "<props-fallback>"
            ? index === 1
              ? ""
              : read(`${root}/declarations/props-fallback.d.ts.txt`)
            : read(path.posix.normalize(`${root}/${fragment}`));
      })
      .join("");
    const previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after);
    assert.deepEqual(identity(previous), row.before);
    assert.equal(beforeVNodeExplicitOwnerIn(current), previous);
    assert.equal(beforeVNodeExplicitOwnerIn(previous), previous);
    for (const [pack, inverse] of packs) {
      const older = asArray(pack.compiledPreambles)
        .map((value) => asRecord(value))
        .find((entry) => entry.path === row.path);
      assert.ok(older);
      assert.deepEqual(identity(inverse(current)), older.before);
    }
    for (const unknown of [current + "\n", "!" + current.slice(1)])
      assert.equal(beforeVNodeExplicitOwnerIn(unknown), unknown);
  }
});

test("the owner exclusion follows old library custody and leaves every other canonical alias unchanged", () => {
  const row = files.find((row) => asString(row.path).endsWith("/component-checks.d.ts.txt"));
  assert.ok(row);
  const before = read(asString(row.beforeImage)),
    after = read(asString(row.path));
  const declaration = (text: string, name: string) => {
    const rows = text
      .split("\n")
      .filter(
        (line) =>
          line.startsWith(`export type ${name}<`) || line.startsWith(`export type ${name} =`),
      );
    assert.equal(rows.length, 1, name);
    return rows[0]!;
  };
  const old = declaration(before, "$UsesCallableProps"),
    current = declaration(after, "$UsesCallableProps");
  assert.equal(
    current,
    old.replace(
      "| { readonly __vizeComponentMarker: true } ? false",
      "| { readonly __vizeComponentMarker: true } | { __vizeResolveProps?: unknown } ? false",
    ),
  );
  assert.equal(after, before.replace(old, current), "all other canonical bytes unchanged");
  for (const name of [
    "$IsLibraryGenericExport",
    "$PropsResolver",
    "$CallablePropsResolver",
    "$PropsResolverFor",
    "$ResolvedContextProps",
    "$PropChecker",
    "$UsageProps",
    "$UsageInstanceProps",
  ])
    assert.equal(declaration(after, name), declaration(before, name), name);
  const inline = read(
    "crates/vize_canon/src/virtual_ts/scope/component_prop_checker/check_helpers.rs",
  );
  assert.ok(inline.includes(JSON.stringify("  " + current.replace(/^export /u, "") + "\n")));
});
