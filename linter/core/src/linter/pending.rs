//! Owned private results before the final suppression/publication boundary.

use super::LintResult;
use core::fmt;
use vize_linter_rule::diagnostic::{DiagnosticBatch, Severity};
use vize_shared_lib::String;

#[derive(Clone)]
pub(crate) struct PendingLintResult {
    pub(crate) filename: String,
    pub(crate) diagnostics: DiagnosticBatch,
    pub(crate) error_count: usize,
    pub(crate) warning_count: usize,
}

/// This conversion is deliberately ordinary-only. A producer with operational
/// entries must pass its existing private batch, never erase and reconstruct it.
impl From<LintResult> for PendingLintResult {
    fn from(result: LintResult) -> Self {
        Self {
            filename: result.filename,
            diagnostics: result.diagnostics.into(),
            error_count: result.error_count,
            warning_count: result.warning_count,
        }
    }
}

impl PendingLintResult {
    pub(crate) fn into_public(self) -> LintResult {
        LintResult {
            filename: self.filename,
            diagnostics: self.diagnostics.into_public(),
            error_count: self.error_count,
            warning_count: self.warning_count,
        }
    }

    pub(crate) fn has_diagnostics(&self) -> bool {
        !self.diagnostics.is_empty()
    }

    /// Preserve the old empty-result ownership and range-only unstable sort.
    pub(crate) fn merge(mut first: Self, second: Self) -> Self {
        if second.diagnostics.is_empty() {
            return first;
        }
        if first.diagnostics.is_empty() {
            return second;
        }
        first.error_count += second.error_count;
        first.warning_count += second.warning_count;
        first.diagnostics.append(second.diagnostics);
        first
            .diagnostics
            .sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
        first
    }

    /// Append one ordinary producer's complete findings without sorting them.
    pub(crate) fn append_rules(&mut self, result: LintResult) {
        self.error_count += result.error_count;
        self.warning_count += result.warning_count;
        self.diagnostics.append_rules(result.diagnostics);
    }

    /// Preserve partial findings before propagating an ordinary producer's
    /// returned error. This does not intercept a panic or unwind.
    pub(crate) fn append_rules_with<T>(
        &mut self,
        producer: impl FnOnce(&mut LintResult) -> T,
    ) -> T {
        if let DiagnosticBatch::Plain(diagnostics) = &mut self.diagnostics {
            let mut result = LintResult {
                filename: std::mem::take(&mut self.filename),
                diagnostics: std::mem::take(diagnostics),
                error_count: self.error_count,
                warning_count: self.warning_count,
            };
            let outcome = producer(&mut result);
            self.filename = result.filename;
            *diagnostics = result.diagnostics;
            self.error_count = result.error_count;
            self.warning_count = result.warning_count;
            return outcome;
        }
        let mut result = LintResult {
            filename: self.filename.clone(),
            diagnostics: Vec::new(),
            error_count: 0,
            warning_count: 0,
        };
        let outcome = producer(&mut result);
        self.append_rules(result);
        outcome
    }

    pub(crate) fn recount(&mut self) {
        self.error_count = 0;
        self.warning_count = 0;
        for diagnostic in self.diagnostics.iter() {
            match diagnostic.severity {
                Severity::Error => self.error_count += 1,
                Severity::Warning => self.warning_count += 1,
            }
        }
    }
}

// Internal ownership must not introduce an origin field or a different public
// packet name when existing tooling renders a pending result for diagnostics.
impl fmt::Debug for PendingLintResult {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("LintResult")
            .field("filename", &self.filename)
            .field("diagnostics", &self.diagnostics)
            .field("error_count", &self.error_count)
            .field("warning_count", &self.warning_count)
            .finish()
    }
}

#[cfg(test)]
mod tests;
