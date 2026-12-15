import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  originalNativeBinary,
  outsideImportCaptures,
} from "../../tools/ci/workflows/04-typechecker-native-phases/scripts/outside-import-captures.ts";

test("native qualification reads all four module-qualified Linux CLI captures", (t) => {
  const root = mkdtempSync(join(tmpdir(), "outside-import-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const original = "outside_import_preserves_original_type_libraries_and_real_cli_diagnostics";
  const redirected = "expanded_program_cache_redirect_stays_outside_authored_workspace";
  const cases = [
    redirected,
    "outside_import_keeps_direct_scoped_type_packages_at_the_config_anchor",
    original,
    "type_config_anchor_does_not_expose_app_modules_to_sibling_sources",
  ];
  for (const name of cases) {
    const dir = join(root, `check_outside_import_types_cli::${name}`);
    mkdirSync(dir);
    writeFileSync(join(dir, "oracle.json"), JSON.stringify({ nativeBinary: `/native/${name}` }));
    const file = name === redirected ? "redirected-cache.json" : "cli.json";
    writeFileSync(join(dir, file), JSON.stringify({ cliBinary: "/bin/vize" }));
  }
  for (const dir of ["editor-original-script", "editor-monorepo-alias"]) mkdirSync(join(root, dir));
  assert.equal(originalNativeBinary(root), `/native/${original}`);
  const captures = outsideImportCaptures(root);
  assert.deepEqual(
    captures.map((capture) => capture.name),
    cases,
  );
  assert.ok(captures.every((capture) => capture.cli.cliBinary === "/bin/vize"));

  const cache = join(root, `check_outside_import_types_cli::${redirected}`);
  rmSync(join(cache, "redirected-cache.json"));
  writeFileSync(join(cache, "cli.json"), "{}");
  assert.throws(() => outsideImportCaptures(root), /redirected-cache\.json/u);
  rmSync(cache, { recursive: true });
  assert.throws(() => outsideImportCaptures(root), assert.AssertionError);
});

test("an absent or empty native path stops qualification before process tests", (t) => {
  const root = mkdtempSync(join(tmpdir(), "missing-oracle-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const name = "outside_import_preserves_original_type_libraries_and_real_cli_diagnostics";
  const dir = join(root, `check_outside_import_types_cli::${name}`);
  mkdirSync(dir);
  assert.throws(() => originalNativeBinary(root), /oracle\.json/u);
  writeFileSync(join(dir, "oracle.json"), JSON.stringify({ nativeBinary: "" }));
  assert.throws(() => originalNativeBinary(root), /Missing nativeBinary/u);
});
