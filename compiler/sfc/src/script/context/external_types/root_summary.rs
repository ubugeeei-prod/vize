//! The summary of a compiled file's own script, kept for the next reader.
//!
//! A host asks whether a script needs a TypeScript project
//! (`SfcTypeProject::is_needed_by`) and the compile then collects that same
//! script's imported types: two parses of one text for one answer. The
//! summary is a pure function of the text, so the last two answers on this
//! thread are kept (a file has at most a `<script>` and a `<script setup>`)
//! and a reader with the same text, compared in full, takes a copy.

use std::cell::RefCell;

use vize_carton::String;

use super::FileTypeSummary;
use super::bindings::ImportBinding;
use super::extract_script_summary_binding;

type Entry = (String, FileTypeSummary, Vec<ImportBinding>);

thread_local! {
    static RECENT: RefCell<[Option<Entry>; 2]> = const { RefCell::new([None, None]) };
}

/// `extract_script_summary_binding(source, _, false, _)` for a root script:
/// the summary and the bindings of its named type imports.
pub(super) fn root_script_summary(source: &str) -> (FileTypeSummary, Vec<ImportBinding>) {
    let hit = RECENT.with(|recent| {
        recent
            .borrow()
            .iter()
            .flatten()
            .find(|(text, _, _)| text.as_str() == source)
            .map(|(_, summary, bindings)| (summary.clone(), bindings.clone()))
    });
    if let Some(hit) = hit {
        return hit;
    }
    let mut summary = FileTypeSummary::default();
    let mut bindings = Vec::new();
    extract_script_summary_binding(source, &mut summary, false, &mut bindings);
    RECENT.with(|recent| {
        let mut recent = recent.borrow_mut();
        recent.rotate_right(1);
        if let Some(slot) = recent.first_mut() {
            *slot = Some((String::from(source), summary.clone(), bindings.clone()));
        }
    });
    (summary, bindings)
}
