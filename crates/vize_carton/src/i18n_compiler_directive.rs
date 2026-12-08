//! Compiler codes for slot placement, `v-model`, `v-show`, expressions,
//! compiler modes and the extended codes. Registered by
//! [`crate::i18n_compiler`].

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "compiler/ignored-side-effect-tag.message",
        "Tags with side effect (<script> and <style>) are ignored in client component templates.",
    ),
    (
        "compiler/ignored-side-effect-tag.help",
        "move scripts into the component script block and styles into an SFC style block",
    ),
    (
        "compiler/v-slot-misplaced.message",
        "v-slot can only be used on components or <template> tags.",
    ),
    (
        "compiler/v-slot-misplaced.help",
        "wrap the content in `<template #name>`, or move `v-slot` onto the component",
    ),
    (
        "compiler/v-model-no-expression.message",
        "v-model is missing expression.",
    ),
    (
        "compiler/v-model-no-expression.help",
        "bind a writable value, as in `v-model=\"title\"`",
    ),
    (
        "compiler/v-model-malformed-expression.message",
        "v-model value must be a valid JavaScript member expression.",
    ),
    (
        "compiler/v-model-malformed-expression.help",
        "`v-model` writes back to its value, so bind a variable or property such as `form.title`, not a call or a literal",
    ),
    (
        "compiler/v-model-on-scope.message",
        "v-model cannot be used on v-for or v-slot scope variables.",
    ),
    (
        "compiler/v-model-on-scope.help",
        "a scope variable is a local copy; bind the source instead, as in `v-model=\"items[index]\"`",
    ),
    (
        "compiler/v-model-on-props.message",
        "v-model cannot be used on props.",
    ),
    (
        "compiler/v-model-on-props.help",
        "props are read-only; emit `update:<prop>` instead, or copy the prop into local state",
    ),
    (
        "compiler/v-model-arg-on-element.message",
        "v-model argument is not supported on plain elements.",
    ),
    (
        "compiler/v-model-arg-on-element.help",
        "arguments such as `v-model:title` only work on components; use plain `v-model` on native inputs",
    ),
    (
        "compiler/v-show-no-expression.message",
        "v-show is missing expression.",
    ),
    (
        "compiler/v-show-no-expression.help",
        "give the condition, as in `v-show=\"open\"`",
    ),
    (
        "compiler/invalid-expression.message",
        "Error parsing JavaScript expression.",
    ),
    (
        "compiler/invalid-expression.help",
        "a template expression must be a single JavaScript expression; statements such as `if` or `let` are not allowed",
    ),
    (
        "compiler/prefix-id-not-supported.message",
        "prefixIdentifiers option is not supported in this mode.",
    ),
    (
        "compiler/prefix-id-not-supported.help",
        "this mode compiles without prefixing identifiers; remove the `prefixIdentifiers` option",
    ),
    (
        "compiler/module-mode-not-supported.message",
        "ES module mode is not supported in this mode.",
    ),
    (
        "compiler/module-mode-not-supported.help",
        "compile with the function mode here, or switch to a build that emits ES modules",
    ),
    (
        "compiler/cache-handler-not-supported.message",
        "cacheHandlers option is not supported in this mode.",
    ),
    (
        "compiler/cache-handler-not-supported.help",
        "handler caching needs `prefixIdentifiers`; remove the `cacheHandlers` option in this mode",
    ),
    (
        "compiler/scope-id-not-supported.message",
        "scopeId option is not supported in this mode.",
    ),
    (
        "compiler/scope-id-not-supported.help",
        "scoped styles need the module mode; remove the `scopeId` option or switch modes",
    ),
    (
        "compiler/unhandled-code-path.message",
        "Unhandled code path.",
    ),
    (
        "compiler/unhandled-code-path.help",
        "this is a compiler bug; please report it with the template that triggers it",
    ),
    ("compiler/extend-point.message", "Extension point."),
    (
        "compiler/extend-point.help",
        "this code carries a specific message describing a recovery the parser applied or a compatibility notice",
    ),
    (
        "compiler/directive-contract.message",
        "Directive binding breaks its declared contract.",
    ),
    (
        "compiler/directive-contract.help",
        "use only the modifiers the plugin in `vue.plugins` declares for this directive, and add every required one; `vize plugin inspect` lists them",
    ),
];
