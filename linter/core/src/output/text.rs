//! Rich terminal output using oxc_diagnostics.

use crate::linter::LintResult;
use crate::output::rule_docs_path;
use crate::output::shared::terminal_rule_docs_reference;
use miette::{Diagnostic, SourceCode};
use oxc_diagnostics::{GraphicalReportHandler, GraphicalTheme, NamedSource, OxcDiagnostic};
use oxc_span::Span;
use std::borrow::Cow;
use vize_linter_rule::diagnostic::{HelpRenderTarget, LintDiagnostic, Severity, render_help};
use vize_shared_lib::FxHashMap;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;
use vize_shared_lib::cstr;

/// Format lint results as rich terminal output
pub fn format_text(results: &[LintResult], sources: &[(String, String)]) -> String {
    format_graphical(results, sources, HelpRenderTarget::PlainText)
}

/// Format lint results as a full ANSI report.
pub fn format_ansi(results: &[LintResult], sources: &[(String, String)]) -> String {
    let mut output = format_graphical(results, sources, HelpRenderTarget::Ansi);
    let (errors, warnings) = result_counts(results);

    if !output.is_empty() {
        output.push('\n');
    }
    output.push_str(&format_summary(errors, warnings, results.len()));
    output.push('\n');
    output
}

/// Render every file's reports, in result order.
///
/// Files render independently: each report reads only its own source, and the
/// graphical handler keeps no state between reports. Rendering — snippet
/// layout and help wrapping — dominated a large report on one thread, so files
/// render in parallel and join in their original order, byte for byte.
fn format_graphical(
    results: &[LintResult],
    sources: &[(String, String)],
    help_target: HelpRenderTarget,
) -> String {
    let handler = GraphicalReportHandler::new_themed(GraphicalTheme::unicode());

    // Create a map of filename to source
    let source_map: FxHashMap<&str, &str> = sources
        .iter()
        .map(|(f, s)| (f.as_str(), s.as_str()))
        .collect();
    let render = |result: &LintResult| render_file(&handler, &source_map, result, help_target);

    #[cfg(not(target_arch = "wasm32"))]
    let files: Vec<String> = {
        use rayon::prelude::*;
        results.par_iter().map(render).collect()
    };
    #[cfg(target_arch = "wasm32")]
    let files: Vec<String> = results.iter().map(render).collect();

    let mut output = String::with_capacity(files.iter().map(String::len).sum());
    for file in &files {
        output.push_str(file);
    }
    output
}

fn render_file(
    handler: &GraphicalReportHandler,
    source_map: &FxHashMap<&str, &str>,
    result: &LintResult,
    help_target: HelpRenderTarget,
) -> String {
    let mut output = String::default();
    if result.diagnostics.is_empty() {
        return output;
    }

    // Get source for this file
    let source = source_map
        .get(result.filename.as_str())
        .copied()
        .unwrap_or("");

    let named_source = NamedSource::new(&result.filename, source.to_owned());
    let mut buf = String::default();
    for diagnostic in &result.diagnostics {
        let report = SourcedDiagnostic {
            diagnostic: to_oxc_diagnostic(diagnostic, help_target),
            source: &named_source,
        };

        // Render using oxc_diagnostics
        buf.clear();
        if handler.render_report(&mut buf, &report).is_ok() {
            output.push_str(&buf);
            output.push('\n');
        }
    }
    output
}

/// A diagnostic and its file's source, rendered without a `miette::Report`.
///
/// `OxcDiagnostic::with_source_code` wraps the diagnostic in two `Report`s,
/// and creating each one runs miette's handler hook, which reads half a dozen
/// environment variables under std's process-wide environment lock. The
/// renderer only reads the diagnostic and its source, so this wrapper gives it
/// exactly what miette's own `WithSourceCode` would: every method delegates,
/// and `source_code` falls back to the file's source.
struct SourcedDiagnostic<'a> {
    diagnostic: OxcDiagnostic,
    source: &'a dyn SourceCode,
}

impl std::fmt::Debug for SourcedDiagnostic<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        std::fmt::Debug::fmt(&self.diagnostic, f)
    }
}

impl std::fmt::Display for SourcedDiagnostic<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        std::fmt::Display::fmt(&self.diagnostic, f)
    }
}

impl std::error::Error for SourcedDiagnostic<'_> {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        self.diagnostic.source()
    }
}

impl Diagnostic for SourcedDiagnostic<'_> {
    fn code(&self) -> Option<Cow<'_, str>> {
        self.diagnostic.code()
    }

    fn severity(&self) -> Option<miette::Severity> {
        self.diagnostic.severity()
    }

    fn help(&self) -> Option<Cow<'_, str>> {
        self.diagnostic.help()
    }

    fn note(&self) -> Option<Cow<'_, str>> {
        self.diagnostic.note()
    }

    fn url(&self) -> Option<Cow<'_, str>> {
        self.diagnostic.url()
    }

    fn labels(&self) -> miette::Labels {
        self.diagnostic.labels()
    }

    fn source_code(&self) -> Option<&dyn SourceCode> {
        self.diagnostic.source_code().or(Some(self.source))
    }

    fn related(&self) -> miette::Related<'_> {
        self.diagnostic.related()
    }

    fn diagnostic_source(&self) -> Option<&dyn Diagnostic> {
        self.diagnostic.diagnostic_source()
    }
}

fn to_oxc_diagnostic(diagnostic: &LintDiagnostic, help_target: HelpRenderTarget) -> OxcDiagnostic {
    let formatted_msg = cstr!("[vize:{}] {}", diagnostic.rule_name, diagnostic.message);

    let mut diag = match diagnostic.severity {
        Severity::Error => OxcDiagnostic::error(formatted_msg),
        Severity::Warning => OxcDiagnostic::warn(formatted_msg),
    };

    diag = diag.with_label(Span::new(diagnostic.start, diagnostic.end).primary());

    let docs_path = terminal_rule_docs_reference(&rule_docs_path(diagnostic.rule_name));
    let help = diagnostic
        .help
        .as_ref()
        .map(|help| cstr!("{}\n\nReference: {}", help, docs_path))
        .unwrap_or_else(|| cstr!("Reference: {}", docs_path));
    diag = diag.with_help(render_help(&help, help_target));

    for label in &diagnostic.labels {
        diag = diag
            .and_label(Span::new(label.start, label.end).label(label.message.to_compact_string()));
    }

    diag
}

#[cfg(test)]
mod primary_location_tests {
    use super::format_text;
    use crate::{LintDiagnostic, LintResult};
    use vize_shared_lib::ToCompactString;

    #[test]
    fn secondary_label_does_not_replace_the_diagnostic_header_location() {
        let source = "<thead>\n  <th>Name</th>\n</thead>\n";
        let diagnostic = LintDiagnostic::warn(
            "vue/permitted-contents",
            "invalid child",
            source.find("<th>").unwrap() as u32,
            (source.find("<th>").unwrap() + 4) as u32,
        )
        .with_label("<thead> is open here", 0, 7);
        let result = LintResult {
            filename: "ScoreTable.vue".to_compact_string(),
            diagnostics: vec![diagnostic],
            error_count: 0,
            warning_count: 1,
        };
        let output = format_text(
            &[result],
            &[(
                "ScoreTable.vue".to_compact_string(),
                source.to_compact_string(),
            )],
        );

        assert_eq!(
            strip_ansi(&output).lines().nth(2),
            Some("   ╭─[ScoreTable.vue:2:3]")
        );
    }

    fn strip_ansi(text: &str) -> String {
        let mut output = String::with_capacity(text.len());
        let mut chars = text.chars();
        while let Some(ch) = chars.next() {
            if ch == '\u{1b}' {
                for next in chars.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            } else {
                output.push(ch);
            }
        }
        output
    }
}

fn result_counts(results: &[LintResult]) -> (usize, usize) {
    let errors = results.iter().map(|result| result.error_count).sum();
    let warnings = results.iter().map(|result| result.warning_count).sum();
    (errors, warnings)
}

/// Format a summary line
pub fn format_summary(error_count: usize, warning_count: usize, file_count: usize) -> String {
    let mut parts = Vec::new();

    if error_count > 0 {
        parts.push(cstr!(
            "{} error{}",
            error_count,
            if error_count == 1 { "" } else { "s" }
        ));
    }

    if warning_count > 0 {
        parts.push(cstr!(
            "{} warning{}",
            warning_count,
            if warning_count == 1 { "" } else { "s" }
        ));
    }

    if parts.is_empty() {
        cstr!("No problems found in {} file(s)", file_count)
    } else {
        cstr!(
            "{} in {} file{}",
            parts.join(", "),
            file_count,
            if file_count == 1 { "" } else { "s" }
        )
    }
}
