//! Additional supplemental i18n entries split out to keep source files small.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every extra supplemental entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
    crate::i18n_supplemental_html::register(messages);
    crate::i18n_render::register(messages);
    crate::i18n_compiler::register(messages);
    crate::i18n_l3::register(messages);
    crate::i18n_croquis::register(messages);
    crate::i18n_rules_markup::register(messages);
}

/// Extra supplemental translation entries: `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    // vue/no-multiple-template-root
    (
        "vue/no-multiple-template-root.multiple_root",
        "The template root requires exactly one element.",
    ),
    (
        "vue/no-multiple-template-root.text_root",
        "The template root requires an element rather than texts.",
    ),
    (
        "vue/no-multiple-template-root.disallowed_element",
        "The template root disallows '<{tag}>' elements.",
    ),
    (
        "vue/no-multiple-template-root.disallowed_directive",
        "The template root disallows 'v-for' directives.",
    ),
    (
        "vue/no-multiple-template-root.comment_root",
        "The template root disallows comments.",
    ),
    (
        "vue/no-multiple-template-root.comment_help",
        "Move the comment inside the root element or remove it.",
    ),
    (
        "vue/no-multiple-template-root.help",
        "Wrap the template in one rendered element; keep conditional branches in one v-if chain.",
    ),
    // vue/no-invalid-html-attribute
    (
        "vue/no-invalid-html-attribute.description",
        "Disallow invalid static values for HTML attributes",
    ),
    (
        "vue/no-invalid-html-attribute.empty",
        "The `rel` attribute must not be empty",
    ),
    (
        "vue/no-invalid-html-attribute.wrong_tag",
        "The `rel` attribute is not valid on `<{tag}>`",
    ),
    (
        "vue/no-invalid-html-attribute.invalid",
        "`{value}` is not a valid `rel` value",
    ),
    (
        "vue/no-invalid-html-attribute.invalid_for_tag",
        "`{value}` is not a valid `rel` value on `<{tag}>`",
    ),
    (
        "vue/no-invalid-html-attribute.shortcut",
        "`shortcut` in `rel` must be followed by `icon`",
    ),
    (
        "vue/no-invalid-html-attribute.help",
        "Use only standard `rel` tokens that are allowed for this element, such as `noopener noreferrer` on links or `stylesheet` on link elements.",
    ),
    // vue/v-on-handler-style with eslint-plugin-vue's styles
    (
        "vue/v-on-handler-style.prefer_method_over_inline",
        "Prefer method handler over inline handler in v-on.",
    ),
    (
        "vue/v-on-handler-style.prefer_method_over_inline_without_id_call",
        "Prefer method handler over inline handler in v-on. Note that you may need to create a new method.",
    ),
    (
        "vue/v-on-handler-style.prefer_method_over_inline_function",
        "Prefer method handler over inline function in v-on.",
    ),
    (
        "vue/v-on-handler-style.prefer_method_over_inline_function_without_id_call",
        "Prefer method handler over inline function in v-on. Note that you may need to create a new method.",
    ),
    (
        "vue/v-on-handler-style.prefer_inline_over_method",
        "Prefer inline handler over method handler in v-on.",
    ),
    (
        "vue/v-on-handler-style.prefer_inline_over_inline_function",
        "Prefer inline handler over inline function in v-on.",
    ),
    (
        "vue/v-on-handler-style.prefer_inline_over_inline_function_with_multiple_params",
        "Prefer inline handler over inline function in v-on. Note that the custom event must be changed to a single payload.",
    ),
    (
        "vue/v-on-handler-style.prefer_inline_function_over_method",
        "Prefer inline function over method handler in v-on.",
    ),
    (
        "vue/v-on-handler-style.prefer_inline_function_over_inline",
        "Prefer inline function over inline handler in v-on.",
    ),
    (
        "vue/v-on-handler-style.help_inline",
        "Write the handler as an inline handler (e.g. @click=\"handler()\").",
    ),
    (
        "vue/v-on-handler-style.help_inline_function",
        "Write the handler as an inline function (e.g. @click=\"() => handler()\").",
    ),
    // vue/v-on-event-hyphenation
    (
        "vue/v-on-event-hyphenation.message_never",
        "Custom event listeners on components should not be hyphenated: '{name}'",
    ),
    (
        "vue/v-on-event-hyphenation.help_never",
        "Use camelCase or a single-word event name instead of kebab-case.",
    ),
    // vue/attribute-hyphenation
    (
        "vue/attribute-hyphenation.message_never",
        "Attribute should not be hyphenated",
    ),
    (
        "vue/attribute-hyphenation.help_never",
        "Use camelCase or a single-word attribute name instead of kebab-case.",
    ),
    // The v-else-if, v-pre and v-is rules use eslint-plugin-vue's English
    // messages, so a migrating project sees the wording it already knows.
    // vue/valid-v-else-if
    (
        "vue/valid-v-else-if.description",
        "Enforce valid v-else-if directives",
    ),
    (
        "vue/valid-v-else-if.missing_v_if",
        "'v-else-if' directives require being preceded by the element which has a 'v-if' or 'v-else-if' directive.",
    ),
    (
        "vue/valid-v-else-if.with_v_if",
        "'v-else-if' and 'v-if' directives can't exist on the same element.",
    ),
    (
        "vue/valid-v-else-if.with_v_else",
        "'v-else-if' and 'v-else' directives can't exist on the same element.",
    ),
    (
        "vue/valid-v-else-if.unexpected_argument",
        "'v-else-if' directives require no argument.",
    ),
    (
        "vue/valid-v-else-if.unexpected_modifier",
        "'v-else-if' directives require no modifier.",
    ),
    (
        "vue/valid-v-else-if.expected_value",
        "'v-else-if' directives require that attribute value.",
    ),
    (
        "vue/valid-v-else-if.help",
        "Place v-else-if directly after a v-if or v-else-if element and give it only a condition",
    ),
    // vue/valid-v-pre
    (
        "vue/valid-v-pre.description",
        "Enforce valid v-pre directives",
    ),
    (
        "vue/valid-v-pre.unexpected_argument",
        "'v-pre' directives require no argument.",
    ),
    (
        "vue/valid-v-pre.unexpected_modifier",
        "'v-pre' directives require no modifier.",
    ),
    (
        "vue/valid-v-pre.unexpected_value",
        "'v-pre' directives require no attribute value.",
    ),
    (
        "vue/valid-v-pre.help",
        "Remove the argument, modifier, or value from the v-pre directive",
    ),
    // vue/valid-v-is
    (
        "vue/valid-v-is.description",
        "Enforce valid v-is directives",
    ),
    (
        "vue/valid-v-is.unexpected_argument",
        "'v-is' directives require no argument.",
    ),
    (
        "vue/valid-v-is.unexpected_modifier",
        "'v-is' directives require no modifier.",
    ),
    (
        "vue/valid-v-is.expected_value",
        "'v-is' directives require that attribute value.",
    ),
    (
        "vue/valid-v-is.owner_must_be_html_element",
        "'v-is' directive must be owned by a native HTML element, but '{name}' is not.",
    ),
    (
        "vue/valid-v-is.help",
        "Use v-is with a value on a native HTML element, without an argument or modifier",
    ),
    // vue/no-deprecated-v-is
    (
        "vue/no-deprecated-v-is.description",
        "Disallow the deprecated v-is directive",
    ),
    (
        "vue/no-deprecated-v-is.message",
        "`v-is` directive is deprecated.",
    ),
    (
        "vue/no-deprecated-v-is.help",
        "Use the `is` attribute with the `vue:` prefix instead, for example `is=\"vue:MyComponent\"`",
    ),
];
