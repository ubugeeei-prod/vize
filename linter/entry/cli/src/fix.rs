//! Lint source selection and fix application.

use std::path::Path;

use super::collect::{is_plain_script_path, is_standalone_html_path};
use super::tsrx::is_tsrx_path;
use vize_cli_shared::atomic_write::atomic_write_in_project;
use vize_ir_l1::edit::VersionedSource;
use vize_linter::{JsxLang, LintResult, Linter};
use vize_shared_lib::{SourceRoot, Span, String, ToCompactString, profiler::global_profiler};

const MAX_AUTOFIX_PASSES: usize = 10;

pub(super) fn lint_source_with_optional_fix(
    linter: &Linter,
    path: &Path,
    source: String,
    filename: &str,
    should_fix: bool,
) -> std::io::Result<(String, LintResult, bool)> {
    let initial_result = lint_source(linter, path, &source, filename);
    if !should_fix {
        return Ok((source, initial_result, false));
    }
    let original = source.clone();
    let (source, result) = fix_until_stable(source, initial_result, |source| {
        lint_source(linter, path, source, filename)
    });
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
    let result = lint_source(linter, path, &source, filename);
    fix_until_stable(source, result, |source| {
        lint_source(linter, path, source, filename)
    })
}

pub(super) fn fix_until_stable(
    source: String,
    result: LintResult,
    mut lint: impl FnMut(&str) -> LintResult,
) -> (String, LintResult) {
    let original_result = result.clone();
    let mut document = AutofixDocument {
        revision: 0,
        source,
        result,
    };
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
            return (seen_sources.remove(0), original_result);
        }
        document.result = lint(&fixed_source);
        document.source = fixed_source;
        document.revision += 1;
        seen_sources.push(document.source.clone());
    }
    (document.source, document.result)
}

/// The bytes that produced `result`, owned by the CLI's bounded relint loop.
/// Each accepted pass advances `revision`; fixes apply only to the snapshot
/// whose diagnostics proposed them.
struct AutofixDocument {
    revision: i32,
    source: String,
    result: LintResult,
}

impl AutofixDocument {
    fn apply_fixes(&self) -> Option<String> {
        let root = SourceRoot::new(&self.source).ok()?;
        apply_selected(
            VersionedSource::new(self.revision, self.revision, root),
            &self.result,
        )
    }
}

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

/// Apply one batch of lint fixes to `source`, for callers without a relint loop.
pub(super) fn apply_lint_fixes(source: &str, result: &LintResult) -> Option<String> {
    apply_selected(
        VersionedSource::new(0, 0, SourceRoot::new(source).ok()?),
        result,
    )
}

/// Select every fix edit against `snapshot` through the shared L1 selector:
/// drop invalid ranges, order by (start, end) keeping report order for ties,
/// keep the first nonoverlapping edits, then build the output in one pass.
fn apply_selected(snapshot: VersionedSource<'_, i32>, result: &LintResult) -> Option<String> {
    let candidates = result
        .diagnostics
        .iter()
        .filter_map(|diagnostic| diagnostic.fix.as_ref())
        .flat_map(|fix| &fix.edits)
        .map(|edit| (Span::new(edit.start, edit.end), edit.new_text.as_str()));
    snapshot.apply_selected_edits(snapshot, candidates).ok()?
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
