import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "../../../lib/scripts/files.ts";

const original = "outside_import_preserves_original_type_libraries_and_real_cli_diagnostics";
const redirected = "expanded_program_cache_redirect_stays_outside_authored_workspace";
const cases = [
  redirected,
  "outside_import_keeps_direct_scoped_type_packages_at_the_config_anchor",
  original,
  "type_config_anchor_does_not_expose_app_modules_to_sibling_sources",
];

// libtest names each integration test thread after its full module path.
// The CLI writes each capture under that thread name.
function directory(name: string): string {
  return `check_outside_import_types_cli::${name}`;
}

export function originalNativeBinary(root: string): string {
  const file = join(root, directory(original), "oracle.json");
  const { nativeBinary } = readJson<{ nativeBinary?: string }>(file);
  assert.ok(
    typeof nativeBinary === "string" && nativeBinary.trim(),
    `Missing nativeBinary in ${file}`,
  );
  return nativeBinary;
}

export function outsideImportCaptures(root: string) {
  const directories = readdirSync(root, { withFileTypes: true })
    .filter(
      (e) =>
        e.isDirectory() && !["editor-original-script", "editor-monorepo-alias"].includes(e.name),
    )
    .map((e) => e.name)
    .sort();
  assert.deepEqual(directories, cases.map(directory));
  return cases.map((name) => {
    const dir = join(root, directory(name));
    const phase = name === redirected ? "redirected-cache" : "cli";
    return {
      name,
      dir,
      oracle: readJson<{ nativeBinary: string }>(join(dir, "oracle.json")),
      cli: readJson<{ cliBinary: string }>(join(dir, `${phase}.json`)),
    };
  });
}
