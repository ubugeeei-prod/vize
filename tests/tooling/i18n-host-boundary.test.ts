import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

test("the message catalogs build on the shared library alone", () => {
  const manifest = source("shared/i18n/core/Cargo.toml");
  assert.deepEqual(manifest.match(/\bvize_(?!i18n\b)\w+/gu), ["vize_shared_lib"]);
});

test("all Rust sources retire the L0 locale/global catalog while retaining its portable provider", () => {
  const files = execFileSync("git", ["ls-files", "-z", "--", "*.rs"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
  for (const file of files)
    assert.doesNotMatch(source(file), /\bvize_shared_lib\s*::\s*i18n\b/u, file);
  const compiler = source("shared/lib/src/compiler_error.rs");
  assert.doesNotMatch(compiler, /\b(?:Locale|translator)\b/u);
  assert.match(compiler, /messages\.lookup\(&key\)/u);
  assert.match(
    source("cli/vize/src/commands/explain/page.rs"),
    /localized_message_with\(&catalog\.messages\(\)\)/u,
  );
  assert.match(
    source("compiler/template/ast/src/errors/diagnostic.rs"),
    /localized_message_with\(&translator\(\)\.for_locale\(locale\)\)/u,
  );
});
