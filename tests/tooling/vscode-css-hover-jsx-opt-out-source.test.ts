import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  assertExactCssTree,
  composeForegroundPreparationCheckout,
  originalTypedSourceSha256,
  typedSourcePath,
} from "../../language_tools/editors/vscode/test/css-hover-foreground-source.ts";
import {
  invertJsxOptOutSource,
  jsxOptOutTypedEntry,
  jsxOptOutTypedSourceSha256,
} from "../../language_tools/editors/vscode/test/css-hover-jsx-opt-out-source.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import { warmHoverTypedEntry } from "../../language_tools/editors/vscode/test/css-hover-initial-project-source.ts";

const current = fs.readFileSync(recordedSource(typedSourcePath));
const preceding = fs.readFileSync(
  new URL(`../_fixtures/byte-custody/${typedSourcePath}`, import.meta.url),
);
const original = { ...jsxOptOutTypedEntry, oid: "d378281fbcda6dda2f550e21fa3ccde3905d8a7d" };
const other = { ...original, path: "crates/vize_maestro/src/ide/style.rs", oid: "1".repeat(40) };

test("JSX opt-out composition retains the complete warm-hover history and entire owned tree", () => {
  assert.deepEqual(invertJsxOptOutSource(current), preceding);
  const result = composeForegroundPreparationCheckout(
    [original, other],
    [jsxOptOutTypedEntry, other],
    (name) => {
      assert.equal(name, typedSourcePath);
      return current;
    },
  );
  assertExactCssTree([jsxOptOutTypedEntry, other], result.entries);
  assert(result.layer?.name === "jsx-opt-out-before-ide-context");
  assert.equal(result.layer.sourceSha256, jsxOptOutTypedSourceSha256);
  assert.equal(result.layer.inverseSha256, originalTypedSourceSha256);
  assert.deepEqual(result.layer.changes, [
    {
      path: typedSourcePath,
      before: warmHoverTypedEntry,
      after: jsxOptOutTypedEntry,
    },
  ]);
  assert.equal(result.layer.warmHover.name, "exact-warm-hover-answer");
  const historical = composeForegroundPreparationCheckout(
    [original],
    [warmHoverTypedEntry],
    () => preceding,
  );
  assert.deepEqual(result.layer.warmHover, historical.layer);
});

test("foreign preparation CSS native URI and JSX changes cannot use the finite source inverse", () => {
  const text = current.toString("utf8");
  for (const mutant of [
    text.replace(
      "jsx && !self.state.jsx_typecheck_enabled()",
      "jsx && self.state.jsx_typecheck_enabled()",
    ),
    text.replace("with_foreground_preparation(preparation)", "with_foreground_preparation(None)"),
    text.replace("if ctx.is_in_style()", "if !ctx.is_in_style()"),
    text.replace("ctx.uri, &ctx.content", "uri, &ctx.content"),
    text.replace("cache_native_hover", "unreviewed_cache_hover"),
    text + "\n",
    text.replaceAll("\n", "\r\n"),
  ]) {
    assert.notEqual(mutant, text);
    assert.throws(() => invertJsxOptOutSource(Buffer.from(mutant)), assert.AssertionError);
  }
  for (const bytes of [
    undefined,
    null,
    current.toString("utf8"),
    preceding,
    current.subarray(0, -1),
  ])
    assert.throws(() => invertJsxOptOutSource(bytes), assert.AssertionError);
  assert.throws(
    () =>
      composeForegroundPreparationCheckout(
        [original],
        [{ ...jsxOptOutTypedEntry, mode: "100755" }],
        () => current,
      ),
    assert.AssertionError,
  );
  const foreign = [{ ...other, oid: "2".repeat(40) }, jsxOptOutTypedEntry];
  const result = composeForegroundPreparationCheckout([original, other], foreign, () => current);
  assert.throws(() => assertExactCssTree(foreign, result.entries), assert.AssertionError);
});
