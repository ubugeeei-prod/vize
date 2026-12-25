//! JSX compile errors with their place in the source, for a host that shows them.

#[cfg(feature = "napi")]
use napi_derive::napi;
use vize_compiler_jsx::JsxDiagnostic;

use crate::napi::source_position::position;

/// One compile error on its own, with its place in the source the compile
/// received.
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JsxErrorDetailNapi {
    pub message: String,
    /// One-based line.
    pub line: Option<u32>,
    /// Zero-based column, in UTF-16 code units.
    pub column: Option<u32>,
    pub end_line: Option<u32>,
    pub end_column: Option<u32>,
}

/// The errors of `diagnostics`, or `None` when there are none.
pub(super) fn jsx_error_details(
    source: &str,
    diagnostics: &[JsxDiagnostic],
) -> Option<Vec<JsxErrorDetailNapi>> {
    let details: Vec<_> = (diagnostics.iter())
        .filter(|diagnostic| diagnostic.is_error())
        .map(|diagnostic| {
            let start = position(source, diagnostic.start as usize);
            let end = position(source, diagnostic.end as usize);
            JsxErrorDetailNapi {
                message: diagnostic.message.as_str().into(),
                line: start.map(|(line, _)| line),
                column: start.map(|(_, column)| column),
                end_line: end.map(|(line, _)| line),
                end_column: end.map(|(_, column)| column),
            }
        })
        .collect();
    (!details.is_empty()).then_some(details)
}
