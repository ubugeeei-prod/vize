//! Catalog of cross-file diagnostic codes (`vize:croquis/cf/*`), part 1.
//!
//! Call-site messages stay as they are. These entries name the code.
//! The catalog test reads every string in `CrossFileDiagnostic::code`.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every croquis code into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for table in [
        ENTRIES,
        crate::i18n_croquis_more::ENTRIES,
        crate::i18n_croquis_rest::ENTRIES,
        crate::i18n_croquis_last::ENTRIES,
    ] {
        for &(key, en) in table {
            messages.insert(key, en);
        }
    }
}

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "vize:croquis/cf/unused-attrs.message",
        "Fallthrough attributes are passed to a multi-root component that does not use them.",
    ),
    (
        "vize:croquis/cf/unused-attrs.help",
        "Bind `$attrs` explicitly or declare the attributes as props.",
    ),
    (
        "vize:croquis/cf/inherit-attrs-unused.message",
        "`inheritAttrs: false` is set and the component never reads the attributes.",
    ),
    (
        "vize:croquis/cf/inherit-attrs-unused.help",
        "Apply `$attrs` on an element, or stop disabling inheritance.",
    ),
    (
        "vize:croquis/cf/multi-root-attrs.message",
        "A multi-root component receives attributes and has nowhere to put them.",
    ),
    (
        "vize:croquis/cf/multi-root-attrs.help",
        "Give the component a single root or bind `$attrs` on one root.",
    ),
    (
        "vize:croquis/cf/undeclared-emit.message",
        "The component emits an event that is not declared.",
    ),
    (
        "vize:croquis/cf/undeclared-emit.help",
        "Add the event to the `emits` option or `defineEmits`.",
    ),
    (
        "vize:croquis/cf/unused-emit.message",
        "A declared emit is never used.",
    ),
    (
        "vize:croquis/cf/unused-emit.help",
        "Emit the event or remove it from the declaration.",
    ),
    (
        "vize:croquis/cf/unmatched-listener.message",
        "A parent listens for an event the child does not emit.",
    ),
    (
        "vize:croquis/cf/unmatched-listener.help",
        "Listen for a declared emit, or declare the event on the child.",
    ),
    (
        "vize:croquis/cf/unhandled-event.message",
        "A child emits an event that no parent handles.",
    ),
    (
        "vize:croquis/cf/unhandled-event.help",
        "Handle the event on the parent, or stop emitting it.",
    ),
    (
        "vize:croquis/cf/event-modifier.message",
        "An event listener uses a modifier the emit does not support.",
    ),
    (
        "vize:croquis/cf/event-modifier.help",
        "Drop the modifier or emit the event in the form the modifier expects.",
    ),
    (
        "vize:croquis/cf/unmatched-inject.message",
        "`inject` names a key that no ancestor provides.",
    ),
    (
        "vize:croquis/cf/unmatched-inject.help",
        "Provide the key from an ancestor, or inject a key that is provided.",
    ),
    (
        "vize:croquis/cf/unused-provide.message",
        "A provided key is never injected.",
    ),
    (
        "vize:croquis/cf/unused-provide.help",
        "Inject the key in a descendant, or remove the provide.",
    ),
];
