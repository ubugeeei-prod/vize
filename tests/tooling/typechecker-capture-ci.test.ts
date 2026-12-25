import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
const root = fileURLToPath(new URL("../../", import.meta.url));

test("capture never replaces the actual diagnostic assertion and the full tier stays unfiltered", () => {
  const binary = fs.readFileSync(
    path.join(root, "typechecker/typechecker/tests/fix_history_diagnostics.rs"),
    "utf8",
  );
  assert(binary.includes("pub(crate) mod fix_history_runner;"));
  assert(
    binary.includes(
      "use support::fix_history_runner::{check_pack, native_fixture_runtime_disabled};",
    ),
  );
  assert(!binary.includes("fn check_pack("));
  const rust = fs.readFileSync(
    path.join(root, "typechecker/typechecker/tests/support/fix_history_runner.rs"),
    "utf8",
  );
  const comparison = rust.indexOf("let (compared_actual, compared_expected) =");
  const assertion = rust.search(/assert_eq!\(\s*compared_actual\s*,\s*compared_expected\s*,/);
  const capture = rust.indexOf("capture.record(");
  assert(
    comparison >= 0 && assertion > comparison && capture > assertion,
    "expected data must never substitute for actual diagnostics",
  );
  const workflow = fs.readFileSync(
    path.join(root, ".github/workflows/pr-rust-products.yml"),
    "utf8",
  );
  // Queue cohorts run the same assertions in place; only full qualification captures.
  assert(!workflow.includes("VIZE_TEST_FIX_HISTORY_CAPTURE_DIR"));
  const config = fs.readFileSync(path.join(root, ".config/nextest.toml"), "utf8");
  const full = config.slice(config.indexOf("[profile.full]"));
  assert(!full.includes("default-filter"));
  assert(full.includes("retries = 0"));
});
