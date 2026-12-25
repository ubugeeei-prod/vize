//! Catalog of cross-file diagnostic codes, part 4.
//! See [`crate::i18n_croquis`].

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "vize:croquis/cf/computed-side-effects.message",
        "A computed getter writes state or performs another side effect.",
    ),
    (
        "vize:croquis/cf/computed-side-effects.help",
        "Keep the getter pure and move the effect into a watcher.",
    ),
    (
        "vize:croquis/cf/module-scope-reactive.message",
        "Reactive state is created at module scope and shared by every caller.",
    ),
    (
        "vize:croquis/cf/module-scope-reactive.help",
        "Create the state inside `setup` so each component instance owns it.",
    ),
    (
        "vize:croquis/cf/template-ref-timing.message",
        "A template ref is read before the component is mounted.",
    ),
    (
        "vize:croquis/cf/template-ref-timing.help",
        "Read the ref inside `onMounted` or a later hook.",
    ),
    (
        "vize:croquis/cf/async-boundary.message",
        "Reactive state crosses an async boundary and can be observed stale.",
    ),
    (
        "vize:croquis/cf/async-boundary.help",
        "Await inside the effect, or snapshot the value before the first await.",
    ),
    (
        "vize:croquis/cf/injected-async-mutation-race.message",
        "An injected value is mutated from an async task that can race.",
    ),
    (
        "vize:croquis/cf/injected-async-mutation-race.help",
        "Mutate it in a single synchronous turn, or serialize the writes.",
    ),
    (
        "vize:croquis/cf/closure-captures-reactive.message",
        "A closure captures a reactive value and will not see later updates.",
    ),
    (
        "vize:croquis/cf/closure-captures-reactive.help",
        "Read the `ref` inside the closure, not before creating it.",
    ),
    (
        "vize:croquis/cf/object-identity-comparison.message",
        "A reactive object is compared by identity, which changes across unwraps.",
    ),
    (
        "vize:croquis/cf/object-identity-comparison.help",
        "Compare a stable id or the raw object from `toRaw`.",
    ),
    (
        "vize:croquis/cf/reactive-export.message",
        "Reactive state is exported from the module.",
    ),
    (
        "vize:croquis/cf/reactive-export.help",
        "Export a factory that creates the state per caller.",
    ),
    (
        "vize:croquis/cf/shallow-deep-access.message",
        "A deep property of a `shallowReactive` or `shallowRef` value is read as if it were tracked.",
    ),
    (
        "vize:croquis/cf/shallow-deep-access.help",
        "Use `reactive` or `ref` when the nested fields must be tracked.",
    ),
    (
        "vize:croquis/cf/toraw-mutation.message",
        "`toRaw` is used and the raw object is then mutated.",
    ),
    (
        "vize:croquis/cf/toraw-mutation.help",
        "Mutate the reactive proxy, and use `toRaw` only to read.",
    ),
    (
        "vize:croquis/cf/event-listener-leak.message",
        "An event listener is registered and never removed.",
    ),
    (
        "vize:croquis/cf/event-listener-leak.help",
        "Remove the listener in `onUnmounted`.",
    ),
    (
        "vize:croquis/cf/array-mutation.message",
        "An array is mutated by index, which a reactive array does not track.",
    ),
    (
        "vize:croquis/cf/array-mutation.help",
        "Use `push`, `splice`, or replace the array.",
    ),
    (
        "vize:croquis/cf/pinia-getter.message",
        "A Pinia getter is read without `storeToRefs`, so it will not stay reactive.",
    ),
    (
        "vize:croquis/cf/pinia-getter.help",
        "Read the getter through `storeToRefs`.",
    ),
    (
        "vize:croquis/cf/watcheffect-async.message",
        "`watchEffect` starts an async task and cannot clean up the previous run.",
    ),
    (
        "vize:croquis/cf/watcheffect-async.help",
        "Use `watch` with an `onCleanup` handle, and await inside the callback.",
    ),
    (
        "vize:croquis/cf/setup-context-violation.message",
        "Setup context is used in a way Vue does not allow.",
    ),
    (
        "vize:croquis/cf/setup-context-violation.help",
        "Use the setup context only synchronously inside `setup`.",
    ),
];
