//! Additional supplemental i18n entries.
//!
//! `i18n_supplemental.rs` is already at the repository's source-length guard
//! baseline, so new keys are registered here instead. The `i18n` module merges
//! these into the global translator at startup alongside the original
//! supplemental entries.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every extra supplemental entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
    crate::i18n_supplemental_extra2::register(messages);
}

/// Extra supplemental translation entries: `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    // vue/v-on-handler-style
    (
        "vue/v-on-handler-style.description",
        "Enforce writing v-on handlers as method references",
    ),
    (
        "vue/v-on-handler-style.message",
        "Prefer a method reference over an inline function or statement for this v-on handler",
    ),
    (
        "vue/v-on-handler-style.help",
        "Write the handler as a method reference (e.g. @click=\"handler\") instead of an inline function or statement.",
    ),
    // vue/this-in-template
    (
        "vue/this-in-template.description",
        "Disallow `this.` in template expressions",
    ),
    (
        "vue/this-in-template.message",
        "Unexpected usage of 'this.' in a template expression.",
    ),
    (
        "vue/this-in-template.help",
        "Remove the 'this.' prefix; Vue resolves template identifiers against the component instance automatically.",
    ),
    // html/no-dupe-style-properties
    (
        "html/no-dupe-style-properties.description",
        "Disallow duplicate properties in inline style attributes",
    ),
    (
        "html/no-dupe-style-properties.message",
        "Duplicate property '{property}' in inline style",
    ),
    (
        "html/no-dupe-style-properties.help",
        "Remove the duplicate declaration. When a property is declared more than once, only the last value applies, so the earlier ones are dead code.",
    ),
    // vue/no-v-text
    (
        "vue/no-v-text.description",
        "Disallow the v-text directive; prefer mustache interpolation",
    ),
    (
        "vue/no-v-text.message",
        "Avoid the 'v-text' directive; use mustache interpolation {{ }} for text content instead",
    ),
    (
        "vue/no-v-text.help",
        "Replace `v-text=\"expr\"` with mustache interpolation in the element's content (e.g. `<div>{{ expr }}</div>`).",
    ),
    // vue/no-root-v-if
    (
        "vue/no-root-v-if.description",
        "Disallow v-if on the single root element of a template",
    ),
    (
        "vue/no-root-v-if.message",
        "v-if on the single root element can make the whole component render nothing",
    ),
    (
        "vue/no-root-v-if.help",
        "Wrap the content in an always-present root element, or use v-show instead of v-if.",
    ),
    // vue/no-deprecated-html-element-is
    (
        "vue/no-deprecated-html-element-is.description",
        "Disallow the `is` attribute on native HTML elements",
    ),
    (
        "vue/no-deprecated-html-element-is.message",
        "the `is` attribute on native HTML elements (component substitution) was removed in Vue 3",
    ),
    (
        "vue/no-deprecated-html-element-is.help",
        "Use `<component :is=\"...\">` for dynamic components, or prefix the value with `vue:` (e.g. `is=\"vue:MyComponent\"`) for a customized built-in element.",
    ),
    // vue/no-deprecated-inline-template
    (
        "vue/no-deprecated-inline-template.description",
        "Disallow the deprecated `inline-template` attribute",
    ),
    (
        "vue/no-deprecated-inline-template.message",
        "the `inline-template` attribute was removed in Vue 3",
    ),
    (
        "vue/no-deprecated-inline-template.help",
        "Move the markup into the child component or pass it through slots instead of `inline-template`.",
    ),
    // vue/no-empty-component-block
    (
        "vue/no-empty-component-block.description",
        "Disallow empty SFC blocks such as <template></template>, <script></script>, or <style></style>",
    ),
    (
        "vue/no-empty-component-block.message",
        "The <{block}> block is empty",
    ),
    (
        "vue/no-empty-component-block.help",
        "Add meaningful content to the block or remove it entirely.",
    ),
    // vue/no-multiple-objects-in-class
    (
        "vue/no-multiple-objects-in-class.description",
        "Disallow multiple object literals inside a :class array binding",
    ),
    (
        "vue/no-multiple-objects-in-class.message",
        "Multiple object literals in a :class array should be merged into a single object",
    ),
    (
        "vue/no-multiple-objects-in-class.help",
        "Merge the objects into one, e.g. :class=\"[{ a }, { b }]\" becomes :class=\"{ a, b }\".",
    ),
    // vue/valid-template-root
    (
        "vue/valid-template-root.description",
        "Enforce a valid `<template>` root for Vue 3 fragment semantics",
    ),
    (
        "vue/valid-template-root.no_child",
        "The template requires child content",
    ),
    (
        "vue/valid-template-root.non_empty_src",
        "A template with a src attribute must not contain inline content",
    ),
    (
        "vue/valid-template-root.help",
        "Add rendered template content, or keep a template with src empty.",
    ),
    // vue/no-v-for-template-key-on-child
    (
        "vue/no-v-for-template-key-on-child.description",
        "Disallow `key` on the child of a `<template v-for>`",
    ),
    (
        "vue/no-v-for-template-key-on-child.message",
        "the `key` for a `<template v-for>` must be on the `<template>`, not on its child",
    ),
    (
        "vue/no-v-for-template-key-on-child.help",
        "Move the `:key` up onto the `<template v-for>` element. In Vue 3 the key lives on the template, not the child (the reverse of Vue 2).",
    ),
    // vue/require-toggle-inside-transition
    (
        "vue/require-toggle-inside-transition.description",
        "Require a toggle on the element wrapped by `<transition>`",
    ),
    (
        "vue/require-toggle-inside-transition.message",
        "the element inside `<transition>` is expected to have a toggle such as `v-if`, `v-show`, or a bound `:key`",
    ),
    (
        "vue/require-toggle-inside-transition.help",
        "Add `v-if`, `v-show`, `v-else`, `v-else-if`, or a bound `:key`, or use a dynamic `<component :is>`; otherwise the element never enters or leaves and the `<transition>` does nothing.",
    ),
    // vue/no-array-index-key
    (
        "vue/no-array-index-key.description",
        "Disallow using the v-for index variable directly as the :key",
    ),
    (
        "vue/no-array-index-key.message",
        "Do not use the v-for index as :key; use a stable, unique identifier instead",
    ),
    (
        "vue/no-array-index-key.help",
        "Bind :key to a stable id from the item (e.g. :key=\"item.id\"). The index changes when the list is reordered or filtered, so Vue reuses the wrong element state.",
    ),
    // vue/no-bare-strings-in-template
    (
        "vue/no-bare-strings-in-template.description",
        "Disallow raw human-readable text in the template that should be internationalized",
    ),
    (
        "vue/no-bare-strings-in-template.message",
        "Raw text should be wrapped in a translation function instead of being written directly in the template",
    ),
    (
        "vue/no-bare-strings-in-template.help",
        "Move the text into a translation function, e.g. {{ $t('key') }} for content or :title=\"$t('key')\" for an attribute.",
    ),
    // vue/no-deprecated-filter
    (
        "vue/no-deprecated-filter.description",
        "Disallow deprecated Vue 2 filter syntax using the pipe operator",
    ),
    (
        "vue/no-deprecated-filter.message",
        "Filters were removed in Vue 3; replace the '|' filter with a method call or computed property",
    ),
    (
        "vue/no-deprecated-filter.help",
        "Replace the filter with a method call or computed property (e.g. {{ capitalize(message) }} instead of {{ message | capitalize }}).",
    ),
    // vue/no-deprecated-functional-template
    (
        "vue/no-deprecated-functional-template.description",
        "Disallow the `functional` attribute on the SFC `<template>`",
    ),
    (
        "vue/no-deprecated-functional-template.message",
        "the `functional` attribute on `<template>` (functional SFC templates) was removed in Vue 3",
    ),
    (
        "vue/no-deprecated-functional-template.help",
        "Remove `functional` and use a stateful component, or write the functional component as a plain function (e.g. a render function or JSX).",
    ),
];
