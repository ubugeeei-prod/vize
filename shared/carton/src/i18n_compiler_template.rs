//! Compiler codes for Vue template syntax: end tags, interpolation, directive
//! syntax, and the structural directives (`v-if`, `v-for`, `v-bind`, `v-on`,
//! `v-slot`). Registered by [`crate::i18n_compiler`].

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    ("compiler/invalid-end-tag.message", "Invalid end tag."),
    (
        "compiler/invalid-end-tag.help",
        "this end tag closes no open element; remove it or add the matching start tag",
    ),
    (
        "compiler/missing-end-tag.message",
        "Element is missing end tag.",
    ),
    (
        "compiler/missing-end-tag.help",
        "close the element before its parent ends",
    ),
    (
        "compiler/missing-interpolation-end.message",
        "Interpolation end sign was not found.",
    ),
    (
        "compiler/missing-interpolation-end.help",
        "close the interpolation with `}}`",
    ),
    (
        "compiler/missing-dynamic-directive-argument-end.message",
        "End bracket for dynamic directive argument was not found.",
    ),
    (
        "compiler/missing-dynamic-directive-argument-end.help",
        "close the dynamic argument with `]`, as in `:[key]=\"value\"`",
    ),
    (
        "compiler/missing-directive-name.message",
        "Directive name is missing.",
    ),
    (
        "compiler/missing-directive-name.help",
        "write the directive name after `v-`, as in `v-show`",
    ),
    (
        "compiler/missing-directive-modifier.message",
        "Directive modifier is expected.",
    ),
    (
        "compiler/missing-directive-modifier.help",
        "a `.` must be followed by a modifier name, as in `@click.stop`",
    ),
    (
        "compiler/v-if-no-expression.message",
        "v-if/v-else-if is missing expression.",
    ),
    (
        "compiler/v-if-no-expression.help",
        "give the condition, as in `v-if=\"visible\"`",
    ),
    (
        "compiler/v-if-same-key.message",
        "v-if/v-else-if branches must use unique keys.",
    ),
    (
        "compiler/v-if-same-key.help",
        "give each branch its own `key`, or drop the keys and let Vue generate them",
    ),
    (
        "compiler/v-else-no-adjacent-if.message",
        "v-else/v-else-if has no adjacent v-if.",
    ),
    (
        "compiler/v-else-no-adjacent-if.help",
        "place it right after an element with `v-if` or `v-else-if`; only comments and whitespace may sit between them",
    ),
    (
        "compiler/v-for-no-expression.message",
        "v-for is missing expression.",
    ),
    (
        "compiler/v-for-no-expression.help",
        "write the iteration, as in `v-for=\"item in items\"`",
    ),
    (
        "compiler/v-for-malformed-expression.message",
        "v-for has invalid expression.",
    ),
    (
        "compiler/v-for-malformed-expression.help",
        "use `item in items`, `(item, index) in items` or `(value, key, index) in object`",
    ),
    (
        "compiler/v-for-template-key-placement.message",
        "<template v-for> key should be placed on the <template> tag.",
    ),
    (
        "compiler/v-for-template-key-placement.help",
        "move `:key` from the child element onto `<template v-for>`",
    ),
    (
        "compiler/v-bind-no-expression.message",
        "v-bind is missing expression.",
    ),
    (
        "compiler/v-bind-no-expression.help",
        "bind a value, as in `:title=\"title\"`, or use the same-name shorthand `:title` (Vue 3.4+)",
    ),
    (
        "compiler/v-bind-same-name-shorthand.message",
        "v-bind shorthand requires prop name.",
    ),
    (
        "compiler/v-bind-same-name-shorthand.help",
        "the same-name shorthand needs a static name, as in `:title`; a dynamic `:[name]` needs a value",
    ),
    (
        "compiler/v-on-no-expression.message",
        "v-on is missing expression.",
    ),
    (
        "compiler/v-on-no-expression.help",
        "give a handler, as in `@click=\"save\"`, or use a modifier-only form such as `@submit.prevent`",
    ),
    (
        "compiler/v-slot-unexpected-directive-on-slot-outlet.message",
        "Unexpected custom directive on <slot> outlet.",
    ),
    (
        "compiler/v-slot-unexpected-directive-on-slot-outlet.help",
        "`<slot>` renders no element of its own; move the directive to an element inside or around it",
    ),
    (
        "compiler/v-slot-mixed-slot-usage.message",
        "Mixed v-slot usage with named slots detected.",
    ),
    (
        "compiler/v-slot-mixed-slot-usage.help",
        "when a component has named slots, put the default slot in `<template #default>` too",
    ),
    (
        "compiler/v-slot-duplicate-slot-names.message",
        "Duplicate slot names detected.",
    ),
    (
        "compiler/v-slot-duplicate-slot-names.help",
        "each slot of a component may be provided once; merge the two `<template>`s",
    ),
    (
        "compiler/v-slot-extraneous-default-slot-children.message",
        "Extraneous children found when component already has an explicit default slot.",
    ),
    (
        "compiler/v-slot-extraneous-default-slot-children.help",
        "move these children into `<template #default>`, or remove the explicit default slot",
    ),
];
