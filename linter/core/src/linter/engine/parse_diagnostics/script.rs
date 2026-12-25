//! Scripts with a syntax error.
//!
//! When the parser gives up, every rule sees an empty program: without this
//! error the file would look clean, and each name the template reads would look
//! undefined.

use oxc_allocator::Allocator;
use oxc_diagnostics::OxcDiagnostic;
use oxc_parser::{ParseOptions, ParserReturn};
use oxc_span::SourceType;
use vize_compiler_sfc::SfcScriptBlock;
use vize_shared_lib::ToCompactString;

use crate::linter::PendingLintResult;
use crate::linter::config::Linter;
use crate::linter::script_rules::parse_module;
use crate::rules::script::script_source_type;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_linter_rule::lint_result::LintResult;
use vize_linter_rule::script_parses::SfcScripts;

const SCRIPT_PARSE_RULE: &str = "parser/script";

/// Rules that conclude from what a script does not declare.
const ABSENCE_RULES: &[&str] = &["vue/no-undefined-refs"];

/// The parser found a syntax error, whether or not it could read on.
fn is_broken(parsed: &ParserReturn<'_>) -> bool {
    parsed.panicked || !parsed.diagnostics.is_empty()
}

/// The parser's own error and its place in a script of `len` bytes.
fn syntax_error<'p>(
    parsed: &'p ParserReturn<'_>,
    len: usize,
) -> (Option<&'p OxcDiagnostic>, usize, usize) {
    // The error that stopped the parser is its last one.
    let error = if parsed.panicked {
        parsed.diagnostics.last()
    } else {
        parsed.diagnostics.first()
    };
    let label = error.and_then(|error| {
        error
            .labels
            .iter()
            .find(|label| label.primary())
            .or_else(|| error.labels.first())
    });
    let (start, end) = label.map_or((0, len), |label| {
        let start = (label.offset() as usize).min(len);
        (start, start.saturating_add(label.len() as usize).min(len))
    });
    (error, start, end)
}

/// Vize lints this block's own text: it is not an `src` import, and its
/// language is one the parser reads.
fn is_readable(block: &SfcScriptBlock<'_>) -> bool {
    block.src.is_none()
        && block.lang.as_deref().is_none_or(|lang| {
            matches!(
                lang.trim().to_ascii_lowercase().as_str(),
                "" | "js" | "javascript" | "jsx" | "ts" | "typescript" | "tsx"
            )
        })
}

/// The language a block is written in. Without `lang` it is JavaScript.
fn block_language(lang: Option<&str>) -> SourceType {
    match lang.map(|lang| lang.trim().to_ascii_lowercase()).as_deref() {
        Some("ts" | "typescript") => SourceType::ts(),
        Some("tsx") => SourceType::tsx(),
        _ => SourceType::jsx(),
    }
    .with_module(true)
}

/// The syntax errors of the scripts of one linted file.
pub(in crate::linter) trait BrokenScripts {
    /// Report the syntax error of a parsed module, if it has one.
    fn append_broken_module(&mut self, parsed: &ParserReturn<'_>, source: &str, offset: usize);
    /// Report the script if it is also broken in each of its own `languages`.
    fn confirm_broken_script(&mut self, source: &str, offset: usize, languages: &[SourceType]);
}

impl BrokenScripts for LintResult {
    #[inline]
    fn append_broken_module(&mut self, parsed: &ParserReturn<'_>, source: &str, offset: usize) {
        if is_broken(parsed)
            && let Ok(language) = SourceType::from_path(self.filename.as_str())
        {
            let language = language.with_jsx(language.is_javascript() || language.is_jsx());
            if language.is_javascript() && !language.is_commonjs() {
                // The name does not say whether this is a script or a module.
                let languages = [language.with_unambiguous(true), language.with_module(true)];
                self.confirm_broken_script(source, offset, &languages);
            } else {
                self.confirm_broken_script(source, offset, &[language]);
            }
        }
    }

    /// Report the script if it is also broken in each of its own `languages`.
    ///
    /// Rules read every script as TypeScript, which refuses valid JSX in a `.js`
    /// file, the bare constants of a `.d.ts` file, and a `for await` loop at the
    /// top of a `<script setup>` that has no imports.
    ///
    /// Vize does not read Flow, so a Flow file is not a broken one. What the
    /// parser reads past in a `.d.ts` file, such as a second `declare`, is an
    /// error to TypeScript only when it checks libraries.
    #[cold]
    fn confirm_broken_script(&mut self, source: &str, offset: usize, languages: &[SourceType]) {
        let allocator = Allocator::default();
        let mut first = None;
        for &language in languages {
            let options = ParseOptions {
                // A `.js` file can be a CommonJS module, whose top level may return.
                allow_return_outside_function: language.is_javascript()
                    && language.is_unambiguous(),
                allow_ambient_module_attributes: true,
                ..ParseOptions::default()
            };
            let parsed = parse_module(&allocator, source, language, options);
            let broken = if language.is_typescript_definition() {
                parsed.panicked
            } else {
                is_broken(&parsed) && !parsed.is_flow_language
            };
            if !broken {
                return;
            }
            first.get_or_insert((language, parsed));
        }
        let Some((language, parsed)) = first else {
            return;
        };
        let (error, start, end) = syntax_error(&parsed, source.len());
        if language.is_javascript() && holds_types(&allocator, source, start) {
            return;
        }
        self.diagnostics.push(LintDiagnostic::error(
            SCRIPT_PARSE_RULE,
            error.map_or_else(
                || "Unexpected token".into(),
                |error| error.message.to_compact_string(),
            ),
            (offset + start) as u32,
            (offset + end) as u32,
        ));
        self.error_count += 1;
    }
}

/// JavaScript stops at `error` where TypeScript reads on: the file holds types.
///
/// Only Flow has types in JavaScript, and its library definitions carry no
/// `@flow` comment. No parser here can say whether such a file is broken.
fn holds_types(allocator: &Allocator, source: &str, error: usize) -> bool {
    let typed = script_source_type().with_jsx(true).with_module(true);
    let parsed = parse_module(allocator, source, typed, ParseOptions::default());
    !is_broken(&parsed) || syntax_error(&parsed, source.len()).1 > error
}

/// Whether a block that something already parsed matches `test`.
fn any_parsed(scripts: &SfcScripts<'_>, test: impl Fn(&ParserReturn<'_>) -> bool) -> bool {
    scripts.parsed_script_setup().is_some_and(&test) || scripts.parsed_script().is_some_and(&test)
}

impl Linter {
    /// Report each script with a syntax error. If the parser gave up on it, the
    /// error replaces the findings that only follow from that. Parses a block that
    /// no rule read, so the error does not depend on which rules are enabled.
    pub(in crate::linter) fn append_broken_script_diagnostics(
        result: &mut PendingLintResult,
        scripts: &SfcScripts<'_>,
    ) {
        let descriptor = scripts.descriptor();
        if descriptor.script.as_ref().is_some_and(is_readable) {
            scripts.script();
        }
        if descriptor.script_setup.as_ref().is_some_and(is_readable) {
            scripts.script_setup();
        }
        if any_parsed(scripts, is_broken) {
            append_broken_blocks(result, scripts);
        }
    }

    /// Drop the findings that only follow from an unread script.
    pub(in crate::linter::engine) fn drop_absence_findings(
        result: &mut PendingLintResult,
        scripts: &SfcScripts<'_>,
    ) {
        if any_parsed(scripts, |parsed| parsed.panicked) {
            retain_present_findings(result);
        }
    }
}

#[cold]
fn retain_present_findings(result: &mut PendingLintResult) {
    result
        .diagnostics
        .retain_rules(|diagnostic| !ABSENCE_RULES.contains(&diagnostic.rule_name));
    result.recount();
}

#[cold]
fn append_broken_blocks(result: &mut PendingLintResult, scripts: &SfcScripts<'_>) {
    Linter::drop_absence_findings(result, scripts);
    let descriptor = scripts.descriptor();
    let mut found = LintResult {
        filename: result.filename.clone(),
        diagnostics: Vec::new(),
        error_count: 0,
        warning_count: 0,
    };
    for (block, parsed) in [
        (descriptor.script.as_ref(), scripts.parsed_script()),
        (
            descriptor.script_setup.as_ref(),
            scripts.parsed_script_setup(),
        ),
    ] {
        if let Some(block) = block.filter(|block| is_readable(block))
            && parsed.is_some_and(is_broken)
        {
            found.confirm_broken_script(
                &block.content,
                block.loc.start,
                &[block_language(block.lang.as_deref())],
            );
        }
    }
    result.append_rules(found);
}

#[cfg(test)]
mod tests;
