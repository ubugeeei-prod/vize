//! Supplemental English i18n entries that live in Rust source rather than
//! `i18n/en.json`.
//!
//! Every table here holds `(key, en)`. The Japanese and Chinese text for the
//! same keys lives in the complete `i18n/ja.json` and `i18n/zh.json`
//! catalogs, which ship as the opt-in `@vizejs/locale-ja` and
//! `@vizejs/locale-zh` packages. The `i18n` module merges these English
//! entries into the global translator at startup.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every supplemental entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
    crate::i18n_supplemental_extra::register(messages);
}

/// Supplemental translation entries: `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    // vue/valid-v-cloak
    (
        "vue/valid-v-cloak.description",
        "Enforce valid v-cloak directives",
    ),
    (
        "vue/valid-v-cloak.unexpected_value",
        "v-cloak directives require no value",
    ),
    (
        "vue/valid-v-cloak.unexpected_argument",
        "v-cloak directives require no argument",
    ),
    (
        "vue/valid-v-cloak.unexpected_modifier",
        "v-cloak directives require no modifier",
    ),
    (
        "vue/valid-v-cloak.help",
        "Remove the value, argument, or modifier from the v-cloak directive",
    ),
    // vue/valid-v-once
    (
        "vue/valid-v-once.description",
        "Enforce valid v-once directives",
    ),
    (
        "vue/valid-v-once.unexpected_value",
        "v-once directives require no value",
    ),
    (
        "vue/valid-v-once.unexpected_argument",
        "v-once directives require no argument",
    ),
    (
        "vue/valid-v-once.unexpected_modifier",
        "v-once directives require no modifier",
    ),
    (
        "vue/valid-v-once.help",
        "Remove the value, argument, or modifier from the v-once directive",
    ),
    // vue/valid-v-text
    (
        "vue/valid-v-text.description",
        "Enforce valid v-text directives",
    ),
    (
        "vue/valid-v-text.missing_expression",
        "v-text directives require that attribute value",
    ),
    (
        "vue/valid-v-text.unexpected_argument",
        "v-text directives require no argument",
    ),
    (
        "vue/valid-v-text.unexpected_modifier",
        "v-text directives require no modifier",
    ),
    (
        "vue/valid-v-text.help",
        "Add an expression to the v-text directive and remove any argument or modifier",
    ),
    // vue/valid-v-html
    (
        "vue/valid-v-html.description",
        "Enforce valid v-html directives",
    ),
    (
        "vue/valid-v-html.missing_expression",
        "v-html directives require that attribute value",
    ),
    (
        "vue/valid-v-html.unexpected_argument",
        "v-html directives require no argument",
    ),
    (
        "vue/valid-v-html.unexpected_modifier",
        "v-html directives require no modifier",
    ),
    (
        "vue/valid-v-html.help",
        "Add an expression to the v-html directive and remove any argument or modifier",
    ),
    // vue/no-useless-v-bind
    (
        "vue/no-useless-v-bind.description",
        "Disallow a v-bind whose value is a plain string literal",
    ),
    (
        "vue/no-useless-v-bind.message",
        "Binding ':{name}' to a constant string is unnecessary; use the static attribute '{name}'",
    ),
    (
        "vue/no-useless-v-bind.help",
        "Replace the binding with a static attribute (foo=bar instead of :foo='bar').",
    ),
    // vue/prefer-true-attribute-shorthand
    (
        "vue/prefer-true-attribute-shorthand.description",
        "Prefer the shorthand for a boolean attribute bound to true",
    ),
    (
        "vue/prefer-true-attribute-shorthand.message",
        "':{name}' bound to true can be written as the shorthand '{name}'",
    ),
    (
        "vue/prefer-true-attribute-shorthand.help",
        "Drop the ='true' binding and write the attribute name on its own.",
    ),
    // vue/no-useless-mustaches
    (
        "vue/no-useless-mustaches.description",
        "Disallow a mustache interpolation whose expression is a constant string literal",
    ),
    (
        "vue/no-useless-mustaches.message",
        "Interpolating a constant string is unnecessary; write it as static text",
    ),
    (
        "vue/no-useless-mustaches.help",
        "Replace the mustache with the plain text ({{ 'x' }} becomes x).",
    ),
    // vue/html-button-has-type
    (
        "vue/html-button-has-type.description",
        "Require an explicit valid type on button elements",
    ),
    (
        "vue/html-button-has-type.missing",
        "'<button>' is missing a 'type' attribute; add type=\"button\", \"submit\", or \"reset\"",
    ),
    (
        "vue/html-button-has-type.invalid",
        "'{type}' is not a valid 'type' for '<button>'; use \"button\", \"submit\", or \"reset\"",
    ),
    (
        "vue/html-button-has-type.empty",
        "A value must be set for the '<button>' type attribute",
    ),
    (
        "vue/html-button-has-type.forbidden",
        "'{type}' is forbidden by the configured '<button>' type policy",
    ),
    (
        "vue/html-button-has-type.help",
        "A '<button>' defaults to type=\"submit\", which submits the enclosing form. Set an explicit type=\"button\", \"submit\", or \"reset\".",
    ),
    // vue/component-definition-name-casing
    (
        "vue/component-definition-name-casing.description",
        "Enforce PascalCase or kebab-case for component definition names",
    ),
    (
        "vue/component-definition-name-casing.message",
        "Component name '{name}' is not {casing}",
    ),
    (
        "vue/component-definition-name-casing.help",
        "Rename the component to '{suggestion}'.",
    ),
    (
        "vue/component-definition-name-casing.help_unconvertible",
        "Rename the component to a {casing} name.",
    ),
    // vue/slot-name-casing
    (
        "vue/slot-name-casing.description",
        "Enforce configured casing for rendered slot names",
    ),
    (
        "vue/slot-name-casing.message",
        "Slot name '{name}' is not {casing}",
    ),
    (
        "vue/slot-name-casing.help",
        "Rename the rendered slot outlet to {casing}.",
    ),
    // vue/no-deprecated-router-link-tag-prop
    (
        "vue/no-deprecated-router-link-tag-prop.description",
        "Disallow the deprecated `tag` prop on <router-link>",
    ),
    (
        "vue/no-deprecated-router-link-tag-prop.message",
        "The `tag` prop on `<router-link>` was removed in Vue Router 4; use the v-slot API instead",
    ),
    (
        "vue/no-deprecated-router-link-tag-prop.help",
        "Remove the `tag` prop and render the element yourself using `v-slot` (it exposes `href`, `navigate`, and `isActive`).",
    ),
    // vue/no-negated-v-if-condition
    (
        "vue/no-negated-v-if-condition.description",
        "Disallow a negated v-if condition when the chain has a v-else",
    ),
    (
        "vue/no-negated-v-if-condition.message",
        "Avoid a negated v-if condition when there is a v-else; swap the branches instead",
    ),
    (
        "vue/no-negated-v-if-condition.help",
        "Remove the leading '!' and swap the v-if and v-else branch contents.",
    ),
    // vue/v-on-event-hyphenation
    (
        "vue/v-on-event-hyphenation.description",
        "Enforce hyphenation of custom event names in v-on on components",
    ),
    (
        "vue/v-on-event-hyphenation.message",
        "Custom event listeners on components should be hyphenated: use '{name}'",
    ),
    (
        "vue/v-on-event-hyphenation.help",
        "Rename the listener to kebab-case so it matches the emitted event name.",
    ),
    // html/no-duplicate-class
    (
        "html/no-duplicate-class.description",
        "Disallow duplicate class names in a static class attribute",
    ),
    (
        "html/no-duplicate-class.message",
        "Duplicate class name '{name}'",
    ),
    (
        "html/no-duplicate-class.message_many",
        "Duplicate class names {names}",
    ),
    (
        "html/no-duplicate-class.help",
        "Remove the duplicate occurrence so each class name appears only once in the class attribute.",
    ),
    // vue/no-deprecated-v-on-number-modifiers
    (
        "vue/no-deprecated-v-on-number-modifiers.description",
        "Disallow deprecated numeric `keyCode` modifiers on `v-on`",
    ),
    (
        "vue/no-deprecated-v-on-number-modifiers.message",
        "The numeric keyCode modifier '.{keyCode}' on 'v-on' was removed in Vue 3; use a named key instead",
    ),
    (
        "vue/no-deprecated-v-on-number-modifiers.help",
        "Replace the numeric keyCode modifier with a named key (e.g. @keyup.enter instead of @keyup.13).",
    ),
];
