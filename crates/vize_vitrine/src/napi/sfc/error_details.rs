//! Compile errors with their place in the SFC, for a host that shows them.
//!
//! `errors` crosses the boundary as message strings, and a template gate's
//! message is its whole rendered error list. That text is pinned, so it stays;
//! `errorDetails` carries what it cannot: each error on its own, and the line
//! and column a dev overlay or a terminal points at.

use vize_atelier_sfc::compile_template::template_error_details;
use vize_atelier_sfc::{SfcDescriptor, SfcError};
use vize_l1::container::lang::is_html_template;

use super::types::SfcErrorDetailNapi;

/// `errors` as `errorDetails`, or `None` when there is nothing to report.
///
/// `source` is the text the compile received and `descriptor` its parse, when
/// it parsed.
pub(super) fn error_details(
    source: &str,
    descriptor: Option<&SfcDescriptor<'_>>,
    errors: &[SfcError],
) -> Option<Vec<SfcErrorDetailNapi>> {
    if errors.is_empty() {
        return None;
    }
    let mut details = Vec::with_capacity(errors.len());
    for error in errors {
        if !template_details(source, descriptor, error, &mut details) {
            details.push(detail(
                source,
                error.message.as_str(),
                error.code.as_deref(),
                error.loc.as_ref().map(|loc| (loc.start, loc.end)),
            ));
        }
    }
    Some(details)
}

/// The errors a template gate lists, one detail each. `false` when `error` is
/// not such a list.
fn template_details(
    source: &str,
    descriptor: Option<&SfcDescriptor<'_>>,
    error: &SfcError,
    details: &mut Vec<SfcErrorDetailNapi>,
) -> bool {
    let Some(listed) = template_error_details(&error.message).filter(|list| !list.is_empty())
    else {
        return false;
    };
    // The list's spans are offsets into an authored HTML template's content.
    let base = descriptor
        .and_then(|descriptor| descriptor.template.as_ref())
        .filter(|template| {
            template.src.is_none()
                && is_html_template(template.lang.as_deref())
                && source.get(template.loc.start..template.loc.end) == Some(&*template.content)
        })
        .map(|template| template.loc.start);
    for (index, listed) in listed.iter().enumerate() {
        let span = match (base, listed.span.as_ref()) {
            (Some(base), Some(span)) => {
                let (start, end) = (base + span.start as usize, base + span.end as usize);
                (source.get(start..end) == Some(span.text.as_str())).then_some((start, end))
            }
            // A derived template (pug): the gate located its first error in
            // the authored text.
            (None, _) if index == 0 => error.loc.as_ref().map(|loc| (loc.start, loc.end)),
            _ => None,
        };
        details.push(detail(
            source,
            listed.message.as_str(),
            Some(listed.code.as_str()),
            span,
        ));
    }
    true
}

fn detail(
    source: &str,
    message: &str,
    code: Option<&str>,
    span: Option<(usize, usize)>,
) -> SfcErrorDetailNapi {
    let start = span.and_then(|(start, _)| position(source, start));
    let end = span.and_then(|(_, end)| position(source, end));
    SfcErrorDetailNapi {
        message: message.into(),
        code: code.map(Into::into),
        line: start.map(|(line, _)| line),
        column: start.map(|(_, column)| column),
        end_line: end.map(|(line, _)| line),
        end_column: end.map(|(_, column)| column),
    }
}

/// One-based line and zero-based UTF-16 column of a byte offset.
fn position(source: &str, offset: usize) -> Option<(u32, u32)> {
    let before = source.get(..offset)?;
    let line_start = before.rfind('\n').map_or(0, |index| index + 1);
    let line = before.bytes().filter(|byte| *byte == b'\n').count() + 1;
    let column = before.get(line_start..)?.encode_utf16().count();
    Some((u32::try_from(line).ok()?, u32::try_from(column).ok()?))
}

#[cfg(test)]
mod tests {
    use vize_atelier_sfc::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

    use super::super::types::SfcErrorDetailNapi;
    use super::error_details;

    fn compile(source: &str) -> Option<Vec<SfcErrorDetailNapi>> {
        let descriptor = match parse_sfc(source, SfcParseOptions::default()) {
            Ok(descriptor) => descriptor,
            Err(error) => return error_details(source, None, &[error]),
        };
        let errors = match compile_sfc(&descriptor, SfcCompileOptions::default()) {
            Ok(result) => result.errors,
            Err(error) => vec![error],
        };
        error_details(source, Some(&descriptor), &errors)
    }

    fn at(message: &str, code: &str, start: (u32, u32), end: (u32, u32)) -> SfcErrorDetailNapi {
        SfcErrorDetailNapi {
            message: message.into(),
            code: Some(code.into()),
            line: Some(start.0),
            column: Some(start.1),
            end_line: Some(end.0),
            end_column: Some(end.1),
        }
    }

    #[test]
    fn a_compile_without_errors_has_no_details() {
        assert_eq!(compile("<template><p>ok</p></template>\n"), None);
    }

    #[test]
    fn a_template_error_is_located_in_the_file_not_in_its_block() {
        let source = "<script setup>\nconst counter = 1;\n</script>\n\n<template>\n  <p>é {{ format(counter }}</p>\n</template>\n";
        assert_eq!(
            compile(source),
            Some(vec![at(
                "Error parsing JavaScript expression: mismatched expression delimiters",
                "InvalidExpression",
                // Line 6; `é` is one UTF-16 column wide.
                (6, 10),
                (6, 24),
            )])
        );
    }

    #[test]
    fn every_listed_template_error_is_a_detail_of_its_own() {
        let source = "<template>\n  <p>{{ a( }}</p>\n  <p>{{ b( }}</p>\n</template>\n";
        let message = "Error parsing JavaScript expression: mismatched expression delimiters";
        assert_eq!(
            compile(source),
            Some(vec![
                at(message, "InvalidExpression", (2, 8), (2, 10)),
                at(message, "InvalidExpression", (3, 8), (3, 10)),
            ])
        );
    }

    #[test]
    fn a_script_setup_syntax_error_keeps_its_message_and_gains_its_place() {
        let source = "<script setup>\nconst counter = ref(0;\n</script>\n\n<template>\n  <p>{{ counter }}</p>\n</template>\n";
        assert_eq!(
            compile(source),
            Some(vec![at(
                "<script setup> does not parse\n  Expected `,` or `)` but found `;`",
                "SCRIPT_SETUP_SYNTAX",
                (2, 21),
                (2, 22),
            )])
        );
    }
}
