import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./manifest.mjs";
import { retainedFormatterFunction } from "./formatter-history-source-artifact.ts";

const OWNER = "formatter/formatter/src/template/attributes/tests.rs";
const ORIGINAL = "2d5d6bc0be19870417705dbaa6d1d55e1e532db6d2e39f65fa44e124d231dda3";
const ASSET =
  "tests/_fixtures/differential/formatter-regressions/expression-print-width-7876/attributes-tests.cc87.original.txt";
const NAMES = [
  "render_attribute_uses_single_quotes_when_value_contains_double_quotes",
  "render_attribute_escapes_double_quotes_when_value_contains_both_quote_styles",
  "write_rendered_attribute_indents_multiline_value_lines",
  "write_rendered_attribute_leaves_literal_multiline_values_verbatim",
  "write_rendered_attribute_leaves_template_literal_lines_verbatim",
];

function ownedBytes(root: string, relative: string) {
  const real = fs.realpathSync(path.join(root, relative));
  const contained = path.relative(fs.realpathSync(root), real);
  assert(contained && !contained.startsWith("..") && !path.isAbsolute(contained));
  return fs.readFileSync(real);
}

// The two original struct literals each require the new false fields below. Every
// other authored byte of all five original laws, including their assertions, stays exact.
const REQUIRED_FALSE_FIELDS = [
  "        owns_value_lines: false,\n",
  "        order_sensitive: false,\n",
];
export function validateExpressionWidthWitness(root: string, entry: any, name: string) {
  if (entry.path !== OWNER) return false;
  assert.equal(entry.sha256, ORIGINAL, "original attribute owner pin changed");
  assert.deepEqual(entry.revisions, [
    "8ebaea36738b696ac8423293fc6211e903d9d49b",
    "cc87bb5960ea9e49e82672205df919de58bb4b24",
  ]);
  assert(NAMES.includes(name), "unregistered attribute law");
  const original = ownedBytes(root, ASSET);
  assert.equal(sha256(original), ORIGINAL, "original whole attribute owner changed");
  // Only the five original laws are compared; the rest of the live owner is ordinary work.
  const current = ownedBytes(root, OWNER);
  for (const [index, registered] of NAMES.entries()) {
    const before = retainedFormatterFunction(original, registered).toString();
    const after = retainedFormatterFunction(current, registered).toString();
    if (index < 2) {
      let stripped = after;
      for (const field of REQUIRED_FALSE_FIELDS) {
        assert.equal(stripped.split(field).length, 2, "required false field changed");
        stripped = stripped.replace(field, "");
      }
      assert.equal(stripped, before, "original complete attribute law changed");
    } else assert.equal(after, before, "original complete attribute law changed");
  }
  return true;
}
