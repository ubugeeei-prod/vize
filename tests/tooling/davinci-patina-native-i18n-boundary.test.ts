import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const catalog = "use vize_i18n::{Locale, translator};";
const reporter = "use vize_i18n::{Locale, t, t_fmt};";
const hosts: Record<string, string> = {
  "linter/core/examples/image_alt_measurement/mod.rs": catalog,
  "linter/core/src/native/sfc/context.rs": reporter,
  "linter/core/src/native/sfc/template/context.rs": reporter,
  "linter/core/tests/native_canonical_img_alt/refusals.rs": catalog,
  "linter/core/tests/native_canonical_img_alt/support.rs": catalog,
  "linter/core/tests/native_canonical_tabindex/refusals.rs": catalog,
  "linter/core/tests/native_canonical_tabindex/support.rs": catalog,
  "linter/core/tests/native_sfc_template_lint/support.rs": "use vize_i18n::translator;",
  "linter/core/tests/native_syntax_img_alt.rs": catalog,
  "linter/core/tests/native_syntax_img_alt/support.rs": catalog,
};

test("the native linter reads the real message catalog and no storage of carton", () => {
  for (const [file, declaration] of Object.entries(hosts)) {
    const source = fs.readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.ok(source.includes(declaration), file);
    assert.doesNotMatch(source, /\bvize_carton\b/u, file);
  }
});
