import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { asArray, asRecord, asString, parseJson } from "../../tools/support/json-value.ts";
import {
  beforeVNodeExplicitResolver,
  beforeVNodeExplicitResolverIn,
} from "../../tools/support/compat/content-mapper/vnode-explicit-resolver-transition.ts";
import {
  beforeVNodeFunctionPropsContext,
  beforeVNodeFunctionPropsContextIn,
} from "../../tools/support/compat/content-mapper/vnode-function-props-context-transition.ts";
import { beforeVNodeFunctionPropsIn } from "../../tools/support/compat/content-mapper/vnode-function-props-transition.ts";
import { beforeComponentListenerKeysIn } from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";
import { beforeVNodeExplicitOwner } from "../../tools/support/compat/content-mapper/vnode-explicit-owner-transition.ts";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const identity = (text: string) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
const record = asRecord(
  parseJson(read("tests/_fixtures/tooling/vnode-explicit-resolver/source-transition.json")),
);
const files = asArray(record.files).map((value) => asRecord(value));
const preambles = asArray(record.compiledPreambles).map((value) => asRecord(value));
const context = asRecord(
  parseJson(read("tests/_fixtures/tooling/vnode-function-props-context/source-transition.json")),
);

test("the explicit resolver record preserves all nineteen historical custody images and records", () => {
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.predecessorSourceRevision, "68514e7f76ae081326bda8dbd9bb8c469236a8a9");
  assert.equal(record.sourceRevision, "d7559384eaebd44cfc8f9a645fe24d68c5d81e5f");
  assert.equal(record.testFirstSourceRevision, "4c2a3a21a19617998022b7e2cb3e21fdb8c6226a");
  const history = asArray(record.historicalCustody).map((value) => asRecord(value));
  assert.equal(history.length, 19);
  assert.equal(new Set(history.map((row) => row.path)).size, 19);
  for (const row of history)
    assert.deepEqual(identity(read(asString(row.path))), { bytes: row.bytes, sha256: row.sha256 });
});

test("all nine source and test-owner images have complete forward and inverse custody", () => {
  assert.equal(files.length, 9);
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeExplicitOwner(file, read(file)),
      previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after, file);
    assert.deepEqual(identity(previous), row.before, file);
    let forward = previous;
    for (const value of asArray(row.hunks)) {
      const hunk = asRecord(value),
        before = asString(hunk.before);
      assert.equal(forward.split(before).length, 2);
      forward = forward.replace(before, () => asString(hunk.after));
    }
    assert.equal(forward, current);
    assert.equal(beforeVNodeExplicitResolver(file, current), previous);
    assert.equal(beforeVNodeExplicitResolver(file, previous), previous);
    const old = asArray(context.files)
      .map((value) => asRecord(value))
      .find((value) => value.path === file);
    if (old)
      assert.equal(beforeVNodeFunctionPropsContext(file, current), read(asString(old.beforeImage)));
  }
});

test("unknown bytes missing or duplicate hunks and foreign paths cannot enter the inverse", () => {
  for (const row of files) {
    const file = asString(row.path),
      current = beforeVNodeExplicitOwner(file, read(file)),
      hunk = asString(asRecord(asArray(row.hunks)[0]).after);
    for (const unknown of [
      current + "\n// unknown image\n",
      "!" + current.slice(1),
      current.replace(hunk, ""),
      current.replace(hunk, hunk + hunk),
    ])
      assert.equal(beforeVNodeExplicitResolver(file, unknown), unknown);
    assert.equal(beforeVNodeExplicitResolver(`foreign/${file}`, current), current);
  }
});

test("both pure owning concat images restore explicit context original and listener predecessors", () => {
  const composition = asRecord(record.preambleComposition),
    root = asString(composition.root),
    fragments = asArray(composition.fragments).map((value) => asString(value));
  for (const value of asArray(composition.closure)) {
    const row = asRecord(value);
    const file = asString(row.path);
    assert.deepEqual(identity(beforeVNodeExplicitOwner(file, read(file))), row.after);
    if (!asString(row.path).endsWith("/component-checks.d.ts.txt"))
      assert.deepEqual(row.before, row.after, "all other owning concat inputs unchanged");
  }
  const original = asRecord(
    parseJson(read("tests/_fixtures/tooling/vnode-function-props/source-transition.json")),
  );
  const listener = asRecord(
    parseJson(read("tests/_fixtures/tooling/component-listener-keys.json")),
  );
  for (const [index, row] of preambles.entries()) {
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
                return beforeVNodeExplicitOwner(file, read(file));
              })(),
      )
      .join("");
    const previous = read(asString(row.beforeImage));
    assert.deepEqual(identity(current), row.after);
    assert.deepEqual(identity(previous), row.before);
    assert.equal(beforeVNodeExplicitResolverIn(current), previous);
    assert.equal(beforeVNodeExplicitResolverIn(previous), previous);
    for (const [pack, inverse] of [
      [context, beforeVNodeFunctionPropsContextIn],
      [original, beforeVNodeFunctionPropsIn],
      [listener, beforeComponentListenerKeysIn],
    ] as const) {
      const prior = asArray(pack.compiledPreambles)
        .map((value) => asRecord(value))
        .find((value) => value.path === row.path);
      assert.ok(prior);
      assert.deepEqual(identity(inverse(current)), prior.before);
    }
    for (const unknown of [current + "\n", "!" + current.slice(1)])
      assert.equal(beforeVNodeExplicitResolverIn(unknown), unknown);
  }
});

test("only the selector metadata gate changes while existing factory and ownership aliases stay exact", () => {
  const row = files.find((row) => asString(row.path).endsWith("/component-checks.d.ts.txt"));
  assert.ok(row);
  const before = read(asString(row.beforeImage)),
    after = beforeVNodeExplicitOwner(asString(row.path), read(asString(row.path)));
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
  const old = declaration(before, "$PropsResolverFor");
  const current = declaration(after, "$PropsResolverFor");
  assert.equal(
    current,
    old.replace(
      ": $UsesCallableProps<C>",
      ": C extends { __vizeResolveProps?: unknown } ? $PropsResolver<C> : $UsesCallableProps<C>",
    ),
  );
  assert.equal(after, before.replace(old, current), "all other canonical bytes unchanged");
  for (const name of [
    "$PropsResolver",
    "$CallablePropsResolver",
    "$IsLibraryGenericExport",
    "$UsesCallableProps",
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
