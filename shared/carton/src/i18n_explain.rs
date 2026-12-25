//! Vocabulary of `vize explain` pages (P4-14c): the labels a page prints
//! around a code's catalogued description, its contract and its help.
//!
//! The severity words and `help` come from the renderer vocabulary
//! ([`crate::i18n_render`]), so a page and a rendered diagnostic say them
//! the same way. Registered by [`crate::i18n_render`].

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert the explain-page vocabulary into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
}

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    ("explain.kind.rule", "lint rule"),
    ("explain.kind.compiler", "compiler error"),
    ("explain.kind.type", "type diagnostic"),
    ("explain.kind.verifier", "L3 verification"),
    ("explain.kind.cross-file", "cross-file diagnostic"),
    ("explain.tier", "tier"),
    ("explain.domain", "domain"),
    ("explain.severity", "severity"),
    ("explain.category", "category"),
    ("explain.stage", "stage"),
    ("explain.autofix", "autofix"),
    ("explain.autofix.yes", "yes"),
    ("explain.autofix.no", "no"),
    ("explain.docs", "docs"),
    ("explain.example.invalid", "invalid"),
    ("explain.example.valid", "valid"),
    ("explain.unknown", "no diagnostic has the code `{code}`"),
    ("explain.did_you_mean", "did you mean `{code}`?"),
    (
        "explain.usage",
        "give a code such as `vue/require-v-for-key` or `compiler/v-if-no-expression`, or `--list` for every code",
    ),
];
