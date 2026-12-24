//! Scripts with a syntax error.
//!
//! When the parser gives up, every rule sees an empty program: without this
//! error the file would look clean, and each name the template reads would look
//! undefined.

use oxc_allocator::Allocator;
use oxc_parser::{ParseOptions, ParserReturn};
use oxc_span::SourceType;
use vize_atelier_sfc::SfcScriptBlock;
use vize_l0::ToCompactString;

use crate::diagnostic::LintDiagnostic;
use crate::linter::PendingLintResult;
use crate::linter::config::{LintResult, Linter};
use crate::linter::script_rules::parse_module;
use crate::linter::sfc_scripts::{SfcScripts, lint_language};

const SCRIPT_PARSE_RULE: &str = "parser/script";

/// Rules that conclude from what a script does not declare.
const ABSENCE_RULES: &[&str] = &["vue/no-undefined-refs"];

/// The parser found a syntax error, whether or not it could read on.
fn is_broken(parsed: &ParserReturn<'_>) -> bool {
    parsed.panicked || !parsed.diagnostics.is_empty()
}

/// The syntax error of a script at `offset`, at the parser's own position.
fn broken_script(parsed: &ParserReturn<'_>, offset: usize, len: usize) -> LintDiagnostic {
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
    LintDiagnostic::error(
        SCRIPT_PARSE_RULE,
        error.map_or_else(
            || "Unexpected token".into(),
            |error| error.message.to_compact_string(),
        ),
        (offset + start) as u32,
        (offset + end) as u32,
    )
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

impl LintResult {
    /// Report the syntax error of a parsed module, if it has one.
    #[inline]
    pub(in crate::linter) fn append_broken_module(
        &mut self,
        parsed: &ParserReturn<'_>,
        source: &str,
        offset: usize,
    ) {
        if is_broken(parsed)
            && let Ok(language) = SourceType::from_path(self.filename.as_str())
        {
            let language = match (language.is_javascript(), language.is_commonjs()) {
                (true, true) => language.with_jsx(true),
                (true, false) => language.with_unambiguous(true).with_jsx(true),
                (false, _) => language,
            };
            self.confirm_broken_script(source, offset, language);
        }
    }

    /// Report the script if it is also broken in its own `language`.
    ///
    /// Rules read every script as TypeScript, which refuses valid JSX in a `.js`
    /// file, the bare constants of a `.d.ts` file, and a `for await` loop at the
    /// top of a `<script setup>` that has no imports.
    ///
    /// Vize does not read Flow, so a Flow file is not a broken one. What the
    /// parser reads past in a `.d.ts` file, such as a second `declare`, is an
    /// error to TypeScript only when it checks libraries.
    #[cold]
    fn confirm_broken_script(&mut self, source: &str, offset: usize, language: SourceType) {
        let allocator = Allocator::default();
        let options = ParseOptions {
            // A `.js` file can be a CommonJS module, whose top level may return.
            allow_return_outside_function: language.is_javascript() && language.is_unambiguous(),
            ..ParseOptions::default()
        };
        let parsed = parse_module(&allocator, source, language, options);
        let broken = if language.is_typescript_definition() {
            parsed.panicked
        } else {
            is_broken(&parsed) && !parsed.is_flow_language
        };
        if broken {
            self.diagnostics
                .push(broken_script(&parsed, offset, source.len()));
            self.error_count += 1;
        }
    }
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
            let language = lint_language(block.lang.as_deref()).with_module(true);
            found.confirm_broken_script(&block.content, block.loc.start, language);
        }
    }
    result.append_rules(found);
}

#[cfg(test)]
mod tests;
