// The pinned editor sessions run the source-built language server, but neither
// their imports nor the paths they name mention a product crate. Their declared
// inputs must select them when only Rust sources change.
import assert from "node:assert/strict";
import { test } from "node:test";
import { planToolingTests } from "../../tools/support/compat/github/plan-tooling-tests.mjs";

const sessions = "tests/tooling/differential-lsp-history.test.ts";

test("a product source change selects the pinned editor sessions", () => {
  for (const path of [
    "crates/vize_patina/src/linter/engine/parse_diagnostics/compatibility.rs",
    "davinci/vize_l2/src/expr/js.rs",
  ])
    assert.ok(planToolingTests([path]).tests.includes(sessions), path);
});

test("Rust integration tests and prose leave the pinned editor sessions out", () => {
  const { tests } = planToolingTests([
    "crates/vize_patina/tests/native_deprecated_element/categories.rs",
    "docs/content/guide/lint.md",
  ]);
  assert.equal(tests.includes(sessions), false);
});
