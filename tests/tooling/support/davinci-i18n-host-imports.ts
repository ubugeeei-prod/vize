/** Exact imports at the existing locale/catalog host callers. */
export const i18nHostImports: Record<string, readonly string[]> = {
  "cli/vize/src/commands/explain/tests.rs": ["use vize_carton::i18n::Locale;"],
  "cli/vize/src/commands/explain/catalog.rs": [
    "use vize_carton::i18n::{Locale, Translator, translator};",
  ],
  "cli/vize/src/commands/explain/page.rs": ["use vize_carton::i18n::Locale;"],
  "cli/vize/src/commands/locale_catalog.rs": [
    "use vize_carton::i18n::{CatalogStatus, Locale, ensure_catalog, take_missing_warning};",
  ],
  "cli/vize/src/commands/lint/rich.rs": [
    "use vize_carton::i18n::{Locale, Translator, translator};",
    "use vize_carton::i18n::Locale;",
  ],
  "cli/vize/src/commands/lint/cross_file/component.rs": [
    "use vize_carton::i18n::{Locale, t, t_fmt};",
  ],
  "cli/vize/tests/diagnostic_render.rs": ["use vize_carton::i18n::{Locale, translator};"],
  "cli/vize/tests/diagnostic_render/cases/markup.rs": ["use vize_carton::i18n::Locale;"],
  "cli/vize/tests/diagnostic_render/cases.rs": ["use vize_carton::i18n::Locale;"],
  "compiler/ast/src/errors/diagnostic.rs": [
    "use vize_carton::i18n::{Locale, translator};",
    "use vize_carton::i18n::{Locale, install_catalog, translator};",
  ],
  "ffi/ffi/src/napi/locale.rs": ["use vize_carton::i18n::{Locale, has_catalog, install_catalog};"],
  "ffi/ffi/src/napi/lint/oxlint_html/tests.rs": [
    "use vize_carton::i18n::{Locale, install_catalog};",
  ],
  "linter/linter/src/lib.rs": ["pub use vize_carton::i18n::Locale;"],
  "linter/linter/src/context.rs": ["use vize_carton::i18n::{Locale, t, t_fmt};"],
  "linter/linter/src/linter/config.rs": ["use vize_carton::i18n::Locale;"],
  "linter/linter/src/native/sfc/context.rs": ["use vize_carton::i18n::{Locale, t, t_fmt};"],
  "linter/linter/src/native/sfc/template/context.rs": [
    "use vize_carton::i18n::{Locale, t, t_fmt};",
  ],
  "linter/linter/src/native/template/context.rs": ["use vize_carton::i18n::{Locale, t, t_fmt};"],
  "linter/linter/src/linter/engine/sfc/facade/tests/content_model.rs": [
    "use vize_carton::i18n::Locale;",
  ],
  "linter/linter/src/rules/vue/no_use_v_else_with_v_for/tests.rs": [
    "use vize_carton::i18n::Translator;",
  ],
  "linter/linter/tests/native_syntax_img_alt.rs": ["use vize_carton::i18n::{Locale, translator};"],
  "linter/linter/tests/native_syntax_img_alt/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/canonical_rule_group/main.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_canonical_tabindex/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_canonical_img_alt/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_canonical_img_alt/refusals.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/examples/image_alt_measurement/mod.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_canonical_tabindex/refusals.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_syntax_img_alt/iframe_has_title.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_syntax_img_alt/tabindex_no_positive.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_header_rules/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_textarea_mustache/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_aria_unsupported_elements/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_header_rules/attributes.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_deprecated_element/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_deprecated_attr/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_inline_style/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_no_v_html/support.rs": [
    "use vize_carton::i18n::{Locale, translator};",
  ],
  "linter/linter/tests/native_template_lint/support.rs": ["use vize_carton::i18n::translator;"],
  "linter/linter/tests/native_sfc_template_lint/support.rs": ["use vize_carton::i18n::translator;"],
  "typechecker/typechecker/src/lib.rs": ["pub use vize_carton::i18n::Locale;"],
  "typechecker/typechecker/src/diagnostic.rs": ["use vize_carton::i18n::{Locale, t, t_fmt};"],
  "ffi/ffi/src/wasm/lint.rs": [
    "use vize_carton::i18n::{Locale as TranslationLocale, t_fmt};",
    "use vize_carton::i18n::{Locale as CatalogLocale, install_catalog};",
    "use vize_carton::i18n::{Locale as CatalogLocale, has_catalog};",
  ],
};

export function withoutI18nHostImports(source: string, file: string): string {
  let storage = source;
  for (const declaration of i18nHostImports[file] ?? []) {
    const escaped = declaration.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    storage = storage.replace(new RegExp(`^\\s*${escaped}$`, "gmu"), "host_i18n_import");
  }
  return storage;
}
