import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { validateJsxDispatch } from "../../tools/support/compat/davinci/lib/rule-parity-dispatch.ts";
import { matchBraceBlock } from "../../tools/support/compat/davinci/lib/rule-parity-rust-text.ts";
import { stripRust } from "../../tools/support/compat/davinci/lib/rust-source.ts";

const engineOwner = fs.readFileSync(
  new URL("../../crates/vize_patina/src/linter/engine.rs", import.meta.url),
  "utf8",
);
const markupOwner = fs.readFileSync(
  new URL("../../crates/vize_patina/src/linter/engine/jsx.rs", import.meta.url),
  "utf8",
);
const engine = `${engineOwner}\n${markupOwner}`;

void test("the moved markup phase remains wired to its actual source owner", () => {
  assert.doesNotThrow(() => validateJsxDispatch(engineOwner, markupOwner));
  assert.throws(() => validateJsxDispatch(engineOwner), /expected one lint_jsx_without_types/u);
  assert.throws(() => validateJsxDispatch(markupOwner), /expected one lint_jsx/u);
  assert.throws(
    () => validateJsxDispatch(engineOwner.replace("mod jsx;", "mod absent;"), markupOwner),
    /owned JSX module declaration/u,
  );
  assert.throws(
    () => validateJsxDispatch(`${engineOwner}\nfn lint_jsx_without_types() {}`, markupOwner),
    /owned JSX module/u,
  );
  assert.throws(() => validateJsxDispatch(engineOwner, ""), /expected one lint_jsx_without_types/u);
});

function bodyRange(source: string, name: string): [number, number] {
  const stripped = stripRust(source);
  const found = new RegExp(`\\bfn\\s+${name}\\b`, "u").exec(stripped);
  assert.ok(found);
  const open = stripped.indexOf("{", found.index);
  return [open + 1, matchBraceBlock(stripped, open)];
}

function changeBody(source: string, name: string, change: (body: string) => string) {
  const [start, end] = bodyRange(source, name);
  const before = source.slice(start, end);
  const after = change(before);
  assert.notEqual(after, before, `negative control must modify ${name}`);
  return source.slice(0, start) + after + source.slice(end);
}

void test("actual JSX public wrapper and owned markup phase retain the dispatch graph", () => {
  assert.doesNotThrow(() => validateJsxDispatch(engine));
  const [start, end] = bodyRange(engine, "lint_jsx_without_types");
  const inline = changeBody(engine, "lint_jsx", () => engine.slice(start, end));
  assert.doesNotThrow(() => validateJsxDispatch(inline));
});

void test("wrapper delegation and type completion must occur exactly once in source order", () => {
  for (const change of [
    (body: string) =>
      body.replace(
        "self.lint_jsx_without_types(source, filename, lang)",
        "self.unknown(source, filename, lang)",
      ),
    (body: string) => `${body}\n self.lint_jsx_without_types(source, filename, lang);`,
    (body: string) =>
      body.replace("append_plain_module_type_diagnostics", "missing_type_completion"),
    (body: string) =>
      body.replace(
        /self,\s*source,\s*filename,\s*&mut result/u,
        "self, other_source, filename, &mut result",
      ),
    (body: string) =>
      body.replace(
        "self.apply_diagnostic_policy(result.into_public())",
        "self.apply_diagnostic_policy(other_result.into_public())",
      ),
    (body: string) =>
      `${body}\n super::native_type_aware::plain_module::append_plain_module_type_diagnostics(self, source, filename, &mut result);`,
    (body: string) => {
      const delegate = "let mut result = self.lint_jsx_without_types(source, filename, lang);";
      return `${body.replace(delegate, "")}\n${delegate}`;
    },
  ]) {
    const modified = changeBody(engine, "lint_jsx", change);
    assert.throws(() => validateJsxDispatch(modified), /dispatch model drift/u);
  }
});

void test("every real markup partition remains required after the helper extraction", () => {
  for (const anchor of [
    "as_markup_rule",
    "jsx_needs_lowering",
    "legacy_keep_mask",
    "lint_markup_l2",
    "lint_markup_root",
    "lint_jsx_fallback_root",
  ]) {
    const modified = changeBody(engine, "lint_jsx_without_types", (body: string) =>
      body.replaceAll(anchor, "missing_partition"),
    );
    assert.throws(() => validateJsxDispatch(modified), /JSX markup phase lost anchor/u);
  }
  const duplicateScript = changeBody(
    engine,
    "lint_jsx_without_types",
    (body: string) => `${body}\n self.lint_jsx_script(source, filename, &mut result);`,
  );
  assert.throws(() => validateJsxDispatch(duplicateScript), /script rules exactly once/u);
});

void test("SFC CSS and direct checker dispatch remain forbidden in the markup phase", () => {
  for (const forbidden of [
    "run_on_sfc",
    "css_rules",
    "native_type_aware",
    "CorsaTypeAwareSession",
    "with_corsa_session",
  ]) {
    const markup = changeBody(
      engine,
      "lint_jsx_without_types",
      (body: string) => `${body}\n ${forbidden}();`,
    );
    assert.throws(() => validateJsxDispatch(markup), /JSX markup phase now references/u);
    const wrapper = changeBody(engine, "lint_jsx", (body: string) => `${body}\n ${forbidden}();`);
    assert.throws(() => validateJsxDispatch(wrapper), /JSX wrapper gained unsupported/u);
  }
});

void test("comment and literal text cannot counterfeit dispatch edges or forbidden calls", () => {
  const comments = changeBody(
    engine,
    "lint_jsx_without_types",
    (body: string) =>
      `${body}\n // native_type_aware::run_on_sfc css_rules\n let text = r#"CorsaTypeAwareSession with_corsa_session"#;`,
  );
  assert.doesNotThrow(() => validateJsxDispatch(comments));
  const counterfeit = changeBody(engine, "lint_jsx", (body: string) =>
    body.replace(
      "self.lint_jsx_without_types(source, filename, lang)",
      '"self.lint_jsx_without_types(source, filename, lang)"',
    ),
  );
  assert.throws(() => validateJsxDispatch(counterfeit), /dispatch model drift/u);
  assert.throws(
    () => validateJsxDispatch(`${engine}\n fn lint_jsx_without_types() {}`),
    /expected one lint_jsx_without_types/u,
  );
});

void test("owned projection is required once after native completion", () => {
  for (const change of [
    (body: string) => body.replace("result.into_public()", "result"),
    (body: string) => `${body}\n result.into_public();`,
    (body: string) => {
      const finish = "self.apply_diagnostic_policy(result.into_public())";
      return body.replace(finish, "").replace("#[cfg", `${finish}; #[cfg`);
    },
    (body: string) => body.replace("result.into_public()", "other_result.into_public()"),
  ]) {
    const modified = changeBody(engine, "lint_jsx", change);
    assert.throws(() => validateJsxDispatch(modified), /dispatch model drift/u);
  }
});
