//! Catalog of cross-file diagnostic codes, part 3.
//! See [`crate::i18n_croquis`].

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "vize:croquis/cf/reactivity-outside-setup.message",
        "A reactive API is called outside `setup`.",
    ),
    (
        "vize:croquis/cf/reactivity-outside-setup.help",
        "Call `ref`, `reactive`, or `computed` inside `setup`.",
    ),
    (
        "vize:croquis/cf/lifecycle-outside-setup.message",
        "A lifecycle hook is registered outside `setup`.",
    ),
    (
        "vize:croquis/cf/lifecycle-outside-setup.help",
        "Register the hook inside `setup`.",
    ),
    (
        "vize:croquis/cf/lifecycle-without-cleanup.message",
        "A lifecycle hook starts work and never cleans it up.",
    ),
    (
        "vize:croquis/cf/lifecycle-without-cleanup.help",
        "Return a stop handle or register the matching unmount hook.",
    ),
    (
        "vize:croquis/cf/watcher-outside-setup.message",
        "`watch` or `watchEffect` is called outside `setup`.",
    ),
    (
        "vize:croquis/cf/watcher-outside-setup.help",
        "Call the watcher inside `setup`.",
    ),
    (
        "vize:croquis/cf/di-outside-setup.message",
        "`provide` or `inject` is called outside `setup`.",
    ),
    (
        "vize:croquis/cf/di-outside-setup.help",
        "Call it inside `setup`.",
    ),
    (
        "vize:croquis/cf/composable-outside-setup.message",
        "A composable is called outside `setup`.",
    ),
    (
        "vize:croquis/cf/composable-outside-setup.help",
        "Call the composable inside `setup` or another composable.",
    ),
    (
        "vize:croquis/cf/spread-breaks-reactivity.message",
        "Spreading a reactive object copies its values and drops the tracking.",
    ),
    (
        "vize:croquis/cf/spread-breaks-reactivity.help",
        "Pass the reactive object itself, or use `toRefs`.",
    ),
    (
        "vize:croquis/cf/reassignment-breaks-reactivity.message",
        "Reassigning a reactive binding replaces it with a plain value.",
    ),
    (
        "vize:croquis/cf/reassignment-breaks-reactivity.help",
        "Mutate the existing object, or reassign a `ref`'s `.value`.",
    ),
    (
        "vize:croquis/cf/value-extraction-breaks-reactivity.message",
        "Reading a reactive value out into a local drops later updates.",
    ),
    (
        "vize:croquis/cf/value-extraction-breaks-reactivity.help",
        "Keep the `ref` or read it inside a `computed` or effect.",
    ),
    (
        "vize:croquis/cf/destructuring-breaks-reactivity.message",
        "Destructuring a reactive object copies the fields and drops tracking.",
    ),
    (
        "vize:croquis/cf/destructuring-breaks-reactivity.help",
        "Use `toRefs` before destructuring.",
    ),
    (
        "vize:croquis/cf/reference-escapes-scope.message",
        "A reactive reference escapes the scope that owns its lifetime.",
    ),
    (
        "vize:croquis/cf/reference-escapes-scope.help",
        "Keep the reference inside that scope, or return a plain snapshot.",
    ),
    (
        "vize:croquis/cf/mutated-after-escape.message",
        "A reactive object is mutated after it has escaped its owner.",
    ),
    (
        "vize:croquis/cf/mutated-after-escape.help",
        "Mutate it before returning, or return a new value.",
    ),
    (
        "vize:croquis/cf/circular-reactive-dependency.message",
        "Reactive computations depend on each other in a cycle.",
    ),
    (
        "vize:croquis/cf/circular-reactive-dependency.help",
        "Break the cycle so one computation does not read the other.",
    ),
    (
        "vize:croquis/cf/watch-can-be-computed.message",
        "A watcher only copies a value into state and can be a computed.",
    ),
    (
        "vize:croquis/cf/watch-can-be-computed.help",
        "Replace the watcher with `computed`.",
    ),
    (
        "vize:croquis/cf/dom-access-without-next-tick.message",
        "The DOM is read before Vue has flushed the update.",
    ),
    (
        "vize:croquis/cf/dom-access-without-next-tick.help",
        "Read the DOM inside `nextTick` or `onMounted`.",
    ),
];
