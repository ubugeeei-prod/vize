//! Diagnostic offset adjustment for extracted template lint results.

use super::super::config::LintResult;
use super::super::pending::PendingLintResult;
use crate::context::offset_diagnostic;

pub(crate) fn offset_result(result: &mut LintResult, byte_offset: u32) {
    if byte_offset == 0 {
        return;
    }

    for diag in &mut result.diagnostics {
        offset_diagnostic(diag, byte_offset);
    }
}

pub(crate) fn offset_pending_result(result: &mut PendingLintResult, byte_offset: u32) {
    if byte_offset == 0 {
        return;
    }

    result
        .diagnostics
        .map_payloads(|diagnostic| offset_diagnostic(diagnostic, byte_offset));
}
