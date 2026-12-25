//! Vocabulary of the Davinci diagnostic renderer (`vize_shared_lib::render`).
//!
//! One entry per `vize_shared_lib::render::Phrase`, keyed by `Phrase::key`.
//! `tests/tooling/davinci-diagnostic-catalog.test.ts` enumerates the phrases
//! from the renderer's source and fails when any key is missing here in any
//! locale, or when the `en` column drifts from the renderer's built-in
//! `EnglishCatalog`.
//!
//! The words sit in a rustc-style frame (`error[code]: …`, `= help: …`), so
//! they are the short labels a native reader expects there, not glosses of
//! the English: Japanese reads 警告 and ヒント in that position, and keeps
//! 提案 for a hint-severity finding so it never collides with the help label;
//! Chinese follows the established 错误 / 警告 / 帮助 rendering of compiler
//! output.

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert the renderer vocabulary into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
    crate::i18n_explain::register(messages);
}

/// `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    ("render.error", "error"),
    ("render.warning", "warning"),
    ("render.info", "info"),
    ("render.hint", "hint"),
    ("render.help", "help"),
    ("render.suggested_fix", "suggested fix"),
    // Witness-derived why notes: `= note: because <fact>`. The footer word
    // names the grounds; Japanese and Chinese then state the fact plainly.
    ("render.why", "note"),
    ("render.because", "because {fact}"),
    (
        "render.fact_fallback",
        "fact group {group} holds for {subject}",
    ),
    (
        "render.witness.unused_bindings",
        "{subject} is a <script setup> binding that nothing reads",
    ),
    (
        "render.witness.html_elements",
        "{subject} is the ancestor element this nesting proof cites",
    ),
    (
        "render.witness.html_composed_nesting",
        "{subject} is rendered where its parent forbids that child",
    ),
    // The closing line of a `vize lint --format rich` report.
    ("render.summary", "{errors} and {warnings} in {files}"),
    ("render.summary.clean", "No problems found in {files}"),
    ("render.summary.errors.one", "1 error"),
    ("render.summary.errors.other", "{count} errors"),
    ("render.summary.warnings.one", "1 warning"),
    ("render.summary.warnings.other", "{count} warnings"),
    ("render.summary.files.one", "1 file"),
    ("render.summary.files.other", "{count} files"),
];
