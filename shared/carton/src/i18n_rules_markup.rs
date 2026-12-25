//! `<rule>.description` for the lint rules that had none in any locale
//! (P4-14b): accessibility, CSS, HTML, Musea, Vapor and Vue template rules
//! here; script and type rules use dedicated modules; ecosystem and Nuxt rules in
//! [`crate::i18n_rules_ecosystem`].
//!
//! The `en` column is the rule's own `RuleMeta` description, byte for byte —
//! `tests/tooling/davinci-diagnostic-catalog.test.ts` reads both from source
//! and fails on drift, and on any of the 249 rules without a description in
//! every locale. The ja and zh text lives in `i18n/ja.json` and
//! `i18n/zh.json`. Japanese follows the "〜を禁止する / 〜を必須にする / 〜を推奨する"
//! register rule catalogues use; Chinese the matching 禁止 / 要求 / 推荐.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every rule-description table into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    let tables = [
        ENTRIES,
        crate::i18n_rules_script::ENTRIES,
        crate::i18n_rules_script_more::ENTRIES,
        crate::i18n_rules_ecosystem::ENTRIES,
        crate::i18n_rules_markup_compatibility::ENTRIES,
        crate::i18n_rules_type_aware::ENTRIES,
    ];
    for &(key, en) in tables.into_iter().flatten() {
        messages.insert(key, en);
    }
}

/// `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    (
        "vue/comment-directive.description",
        "Support comment directives in `<template>`",
    ),
    (
        "vue/html-end-tags.description",
        "Require end tags on HTML elements that may omit them",
    ),
    (
        "vue/jsx-uses-vars.description",
        "Treat variables used in JSX element names as used",
    ),
    (
        "vue/match-component-file-name.description",
        "Require a component name to match its file name",
    ),
    (
        "vue/no-custom-modifiers-on-v-model.description",
        "Disallow custom modifiers on `v-model` used on a component",
    ),
    (
        "vue/no-v-model-on-scope-variable.description",
        "Disallow `v-model` on a `v-for` or `v-slot` variable",
    ),
    (
        "vue/no-ref-object-reactivity-loss.description",
        "Disallow copying a ref value in the same scope",
    ),
    (
        "vue/no-setup-props-reactivity-loss.description",
        "Disallow setup prop reads that lose reactivity",
    ),
    (
        "vue/no-this-in-before-route-enter.description",
        "Disallow `this` in `beforeRouteEnter`",
    ),
    (
        "vue/no-v-for-template-key.description",
        "Disallow `key` on `<template v-for>`",
    ),
    (
        "vue/prefer-prop-type-boolean-first.description",
        "Enforce `Boolean` comes first in component prop types",
    ),
    (
        "vue/require-expose.description",
        "Require declare public properties using `expose`",
    ),
    (
        "vue/valid-model-definition.description",
        "Require valid keys in the model option",
    ),
    (
        "a11y/heading-levels.description",
        "Disallow skipping heading levels",
    ),
    (
        "a11y/landmark-roles.description",
        "Validate landmark role placement and uniqueness",
    ),
    (
        "a11y/placeholder-label-option.description",
        "Require a placeholder label option in a required select",
    ),
    (
        "a11y/use-list.description",
        "Suggest using list elements for bullet-like text",
    ),
    (
        "css/no-display-none.description",
        "Suggest using v-show instead of display: none",
    ),
    (
        "css/no-hardcoded-values.description",
        "Suggest using CSS variables instead of hardcoded values",
    ),
    (
        "css/no-id-selectors.description",
        "Discourage use of ID selectors in CSS",
    ),
    (
        "css/no-important.description",
        "Discourage use of !important in CSS",
    ),
    (
        "css/no-utility-classes.description",
        "Warn against implementing utility classes in component styles",
    ),
    (
        "css/no-v-bind-performance.description",
        "Warn about performance cost of CSS v-bind()",
    ),
    (
        "css/prefer-logical-properties.description",
        "Recommend CSS logical properties for better i18n support",
    ),
    (
        "css/prefer-nested-selectors.description",
        "Recommend using CSS nesting for descendant selectors",
    ),
    (
        "css/prefer-slotted.description",
        "Recommend ::v-slotted() for styling slot content",
    ),
    (
        "css/require-font-display.description",
        "Require font-display in @font-face rules",
    ),
    (
        "html/deprecated-attr.description",
        "Disallow deprecated HTML attributes",
    ),
    (
        "html/deprecated-element.description",
        "Disallow deprecated HTML elements",
    ),
    (
        "html/id-duplication.description",
        "Disallow duplicate element IDs",
    ),
    (
        "html/no-consecutive-br.description",
        "Disallow consecutive <br> elements",
    ),
    (
        "html/no-duplicate-dt.description",
        "Disallow duplicate <dt> names in <dl>",
    ),
    (
        "html/no-empty-palpable-content.description",
        "Disallow empty elements that expect visible content",
    ),
    (
        "html/require-datetime.description",
        "Require datetime attribute on <time> element",
    ),
    (
        "musea/no-empty-variant.description",
        "Disallow empty <variant> blocks",
    ),
    (
        "musea/prefer-design-tokens.description",
        "Prefer design token CSS variables over hardcoded primitive values",
    ),
    (
        "musea/require-component.description",
        "Require a resolvable target component for an <art> block",
    ),
    (
        "musea/unique-variant-names.description",
        "Require unique variant names",
    ),
    (
        "musea/valid-variant.description",
        "Require name attribute in <variant> blocks",
    ),
    (
        "vapor/require-vapor-attribute.description",
        "Suggest adding vapor attribute to script setup",
    ),
    (
        "vue/max-template-complexity.description",
        "Limit a component's own template complexity (cyclomatic and cognitive)",
    ),
    (
        "vue/no-boolean-attr-value.description",
        "Disallow explicit values for boolean HTML attributes",
    ),
    (
        "vue/no-multiple-template-root.description",
        "Disallow multiple root nodes in a template",
    ),
    (
        "vue/no-mutating-props.description",
        "Disallow mutating component props",
    ),
    (
        "vue/no-preprocessor-lang.description",
        "Discourage CSS preprocessor usage in favor of modern CSS",
    ),
    (
        "vue/no-script-non-standard-lang.description",
        "Discourage non-standard script lang values",
    ),
    (
        "vue/no-src-attribute.description",
        "Discourage src attribute on SFC blocks",
    ),
    (
        "vue/no-static-inline-styles.description",
        "Disallow static inline style attributes",
    ),
    (
        "vue/no-template-lang.description",
        "Discourage lang attribute on template block",
    ),
    (
        "vue/prefer-pug-lang.description",
        "Prefer lang=\"pug\" over the legacy jade 1.x template language",
    ),
    (
        "vue/no-unused-components.description",
        "Disallow registering components that are not used inside templates",
    ),
    (
        "vue/no-unused-properties.description",
        "Disallow unused properties defined in defineProps",
    ),
    (
        "vue/no-unused-refs.description",
        "Report template refs (ref=\"x\") that no script binding, useTemplateRef() or $refs reads",
    ),
    (
        "vue/no-unused-script-vars.description",
        "Disallow unused script variables, imports, and parameters",
    ),
    (
        "vue/no-unused-setup-bindings.description",
        "Disallow unread script setup bindings",
    ),
    (
        "vue/prefer-const.description",
        "Require const for bindings the script and template never reassign",
    ),
    (
        "vue/require-component-registration.description",
        "Require explicit import or registration for components",
    ),
    (
        "vue/sfc-element-order.description",
        "Enforce consistent order of SFC top-level elements",
    ),
    (
        "vue/single-style-block.description",
        "Recommend having a single style block",
    ),
    (
        "vue/warn-custom-block.description",
        "Warn about custom blocks in SFC files",
    ),
    (
        "vue/warn-custom-directive.description",
        "Warn about custom directives that need registration",
    ),
];
