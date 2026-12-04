//! Lint source selection and fix application.

use std::path::Path;

use super::collect::{is_plain_script_path, is_standalone_html_path};
use super::tsrx::is_tsrx_path;
use crate::commands::atomic_write::atomic_write_in_project;
use vize_l0::{SourceRoot, Span, String, ToCompactString, profiler::global_profiler};
use vize_l1::edit::{EditError, VersionedSource};
use vize_patina::{JsxLang, LintResult, Linter, TextEdit};

const MAX_AUTOFIX_PASSES: usize = 10;

pub(super) fn lint_source_with_optional_fix(
    linter: &Linter,
    path: &Path,
    source: String,
    filename: &str,
    should_fix: bool,
) -> std::io::Result<(String, LintResult, bool)> {
    if !should_fix {
        let initial_result = lint_source(linter, path, &source, filename);
        return Ok((source, initial_result, false));
    }
    let mut document = AutofixDocument::new(path, source);
    let mut lint = |path: &Path, source: &str| lint_source(linter, path, source, filename);
    document.produce(&mut lint);
    let original = document.source.clone();
    stabilize_document(&mut document, &mut lint);
    let (source, result) = document.into_parts();
    let fixed = source != original;
    if fixed {
        atomic_write_in_project(path, source.as_bytes()).inspect_err(|error| {
            global_profiler().record_fs_write_failure(source.len());
            eprintln!("Failed to write {}: {}", path.display(), error);
        })?;
        global_profiler().record_fs_write(source.len());
    }
    Ok((source, result, fixed))
}

/// Lint `source` and apply the built-in fixes until stable, without writing.
pub(super) fn relint_with_fixes(
    linter: &Linter,
    path: &Path,
    source: String,
    filename: &str,
) -> (String, LintResult) {
    fix_until_stable(path, source, |path, source| {
        lint_source(linter, path, source, filename)
    })
}

pub(super) fn fix_until_stable(
    path: &Path,
    source: String,
    mut lint: impl FnMut(&Path, &str) -> LintResult,
) -> (String, LintResult) {
    let mut document = AutofixDocument::new(path, source);
    document.produce(&mut lint);
    stabilize_document(&mut document, &mut lint);
    document.into_parts()
}

fn stabilize_document(
    document: &mut AutofixDocument<'_>,
    lint: &mut impl FnMut(&Path, &str) -> LintResult,
) {
    let original_result = document.result().clone();
    let mut seen_sources = vec![document.source.clone()];
    for _ in 0..MAX_AUTOFIX_PASSES {
        let Some(fixed_source) = document.apply_fixes() else {
            break;
        };
        if fixed_source == document.source {
            break;
        }
        if seen_sources.contains(&fixed_source) {
            // Conflicting rules must not alternate file bytes across invocations.
            // Terminal reporting only: the caller immediately extracts these
            // restored values; the clone is never offered for another checked plan.
            document.source = seen_sources.remove(0);
            document.result = original_result;
            return;
        }
        document.accept(fixed_source, lint);
        seen_sources.push(document.source.clone());
    }
}

/// One actual CLI processing session, retaining the bytes that produced its diagnostics.
/// This revision belongs to the CLI's bounded relint loop, not an LSP client.
pub(super) struct AutofixDocument<'path> {
    path: &'path Path,
    revision: i32,
    source: String,
    result: LintResult,
}

#[derive(Clone, Copy)]
struct AutofixOwner<'document, 'path>(&'document AutofixDocument<'path>);

impl PartialEq for AutofixOwner<'_, '_> {
    fn eq(&self, other: &Self) -> bool {
        core::ptr::eq(self.0, other.0)
    }
}

impl Eq for AutofixOwner<'_, '_> {}

type AutofixKey<'document, 'path> = (AutofixOwner<'document, 'path>, i32);

impl<'path> AutofixDocument<'path> {
    pub(super) fn new(path: &'path Path, source: String) -> Self {
        Self {
            path,
            revision: 0,
            source,
            // No diagnostics exist before the actual owner is first linted.
            // An empty result needs no allocation and cannot produce an edit.
            result: empty_lint_result(""),
        }
    }

    /// Lint only this owner's original buffer, after the owner is in its final
    /// location. Even an inline source is not moved between lint and planning.
    pub(super) fn produce(&mut self, lint: &mut impl FnMut(&Path, &str) -> LintResult) {
        self.result = lint(self.path, &self.source);
    }

    fn result(&self) -> &LintResult {
        &self.result
    }

    fn into_parts(self) -> (String, LintResult) {
        (self.source, self.result)
    }

    fn snapshot(&self) -> Option<VersionedSource<'_, AutofixKey<'_, 'path>>> {
        Some(VersionedSource::new(
            (AutofixOwner(self), self.revision),
            self.revision,
            SourceRoot::new(&self.source).ok()?,
        ))
    }

    pub(super) fn apply_fixes(&self) -> Option<String> {
        let result = &self.result;
        let mut raw = result
            .diagnostics
            .iter()
            .filter_map(|diagnostic| diagnostic.fix.as_ref())
            .flat_map(|fix| &fix.edits);
        // Keep empty, non-fixable and wholly invalid batches out of snapshot
        // construction. The remaining candidates still use the shared policy.
        let first = raw.find(|edit| {
            let start = edit.start as usize;
            let end = edit.end as usize;
            start <= end
                && end <= self.source.len()
                && self.source.is_char_boundary(start)
                && self.source.is_char_boundary(end)
        })?;
        let Some(snapshot) = self.snapshot() else {
            // Keep the existing behavior beyond the native root's u32 bound.
            return apply_lint_fixes(&self.source, result);
        };
        let candidates = core::iter::once(first)
            .chain(raw)
            .map(|edit| (Span::new(edit.start, edit.end), edit.new_text.as_str()));
        // Keep application in the actual owner so the current-host checks can
        // fold against this same snapshot instead of crossing an outlined callback.
        let prepared = snapshot.with_selected_edits(
            candidates,
            #[inline(always)]
            |edits| edits.apply(snapshot),
        );
        match prepared {
            Ok(fixed) => fixed,
            // Preserve the old allocator/output-size behavior outside native admission.
            Err(EditError::AllocationFailed | EditError::OutputTooLarge) => {
                apply_lint_fixes(&self.source, result)
            }
            // A mismatched or invalid authored snapshot must never be applied unchecked.
            Err(_) => None,
        }
    }

    fn accept(&mut self, source: String, lint: &mut impl FnMut(&Path, &str) -> LintResult) {
        self.source = source;
        // Only accepted changes advance this real host revision; at most ten occur.
        self.revision += 1;
        self.produce(lint);
    }

    #[cfg(test)]
    pub(super) fn parts(&self) -> (&str, &LintResult) {
        (&self.source, self.result())
    }
}

#[cfg(test)]
mod versioned_tests;

fn lint_source(linter: &Linter, path: &Path, source: &str, filename: &str) -> LintResult {
    if is_standalone_html_path(path) {
        linter.lint_standalone_html(source, filename)
    } else if is_plain_script_path(path) {
        linter.lint_script(source, filename)
    } else if is_storybook_csf_path(path) {
        empty_lint_result(filename)
    } else if let Some(lang) = jsx_lang_for_path(path) {
        linter.lint_jsx(source, filename, lang)
    } else if is_tsrx_path(path) {
        linter.lint_tsrx(source, filename)
    } else {
        linter.lint_sfc(source, filename)
    }
}

pub(super) fn apply_lint_fixes(source: &str, result: &LintResult) -> Option<String> {
    let mut edits: Vec<&TextEdit> = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| diagnostic.fix.as_ref())
        .flat_map(|fix| fix.edits.iter())
        .filter(|edit| {
            let start = edit.start as usize;
            let end = edit.end as usize;
            start <= end
                && end <= source.len()
                && source.is_char_boundary(start)
                && source.is_char_boundary(end)
        })
        .collect();

    if edits.is_empty() {
        return None;
    }

    edits.sort_by_key(|edit| (edit.start, edit.end));
    let mut selected = Vec::with_capacity(edits.len());
    let mut last_end = 0u32;
    for edit in edits {
        if edit.start < last_end {
            continue;
        }
        last_end = edit.end;
        selected.push(edit);
    }

    if selected.is_empty() {
        return None;
    }

    let mut fixed = source.to_compact_string();
    for edit in selected.into_iter().rev() {
        fixed.replace_range(edit.start as usize..edit.end as usize, &edit.new_text);
    }
    Some(fixed)
}

pub(super) fn jsx_lang_for_path(path: &Path) -> Option<JsxLang> {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("jsx") => Some(JsxLang::Jsx),
        Some("tsx") => Some(JsxLang::Tsx),
        _ => None,
    }
}

pub(super) fn is_storybook_csf_path(path: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|file_name| file_name.to_str()) else {
        return false;
    };
    file_name.ends_with(".stories.jsx")
        || file_name.ends_with(".stories.tsx")
        || file_name.ends_with(".story.jsx")
        || file_name.ends_with(".story.tsx")
}

fn empty_lint_result(filename: &str) -> LintResult {
    LintResult {
        filename: filename.to_compact_string(),
        diagnostics: Vec::new(),
        error_count: 0,
        warning_count: 0,
    }
}
