/** Whole-byte ancestry and malformed controls for the finite TSX helper edit. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { custody, generatedGolden } from "./support/lsp/experimental-router-goldens.ts";
import {
  applyTsxPropValues,
  tsxPropValuesExpectedPredecessor,
  tsxPropValuesPredecessor,
} from "./support/lsp/experimental-router-tsx-prop-values-14166.ts";
import { componentDisplayNamesPredecessor } from "./support/lsp/experimental-router-component-display-names.ts";
import { componentPropHelperEdits } from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";

test("all six TSX helper successors retain their complete older router output", () => {
  for (const variant of ["lf", "crlf", "explicit"]) {
    const expected = JSON.parse(
      fs.readFileSync(path.join(custody, `${variant}.expected.json`), "utf8"),
    );
    for (const kind of ["valid", "invalid"] as const) {
      const entry = expected.generated[kind];
      const bytes = fs.readFileSync(path.join(custody, entry.file));
      const previous = tsxPropValuesPredecessor(custody, entry, bytes);
      const tsx = componentDisplayNamesPredecessor(custody, entry, bytes).bytes;
      assert.deepEqual(applyTsxPropValues(previous.bytes), tsx);
      assert.equal(generatedGolden(expected, kind), bytes.toString());
      assert.throws(() =>
        tsxPropValuesPredecessor(custody, entry, Buffer.concat([bytes, Buffer.from("\n")])),
      );
    }
    const previousPacket = JSON.parse(
      tsxPropValuesExpectedPredecessor(custody, variant).toString(),
    );
    assert.ok(previousPacket.generated.valid.file.includes(".lazy-constructor-return."));
  }
});

test("missing, duplicate and malformed helper or mapping inputs are refused", () => {
  const expected = JSON.parse(fs.readFileSync(path.join(custody, "lf.expected.json"), "utf8"));
  const bytes = fs.readFileSync(path.join(custody, expected.generated.valid.file));
  const previous = tsxPropValuesPredecessor(custody, expected.generated.valid, bytes).bytes;
  const edit = componentPropHelperEdits()[0]!;
  const text = previous.toString();
  assert.throws(() => applyTsxPropValues(Buffer.from(text.replace(edit.before, ""))));
  assert.throws(() => applyTsxPropValues(Buffer.from(text + edit.before)));
  assert.throws(() =>
    applyTsxPropValues(Buffer.from(text.replace(/\/\/ @vize-map: [^\n]+/gu, ""))),
  );
  const inside = Buffer.byteLength(text.slice(0, text.indexOf(edit.before))) + 1;
  assert.throws(() =>
    applyTsxPropValues(Buffer.from(text.replace(/(\/\/ @vize-map: )\d+:/u, `$1${inside}:`))),
  );
});
