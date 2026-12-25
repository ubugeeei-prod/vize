//! Rewriting of reserved template bindings through their typed property owners.
//!
//! Vue allows template bindings whose names collide with TypeScript reserved
//! identifiers (`static`, `default`, `class`, ...). This module scans an
//! expression and rewrites bare references to bracketed property accesses,
//! while leaving string/regex literals, member
//! accesses, object property keys, and TypeScript `as` assertions untouched.

use super::super::helpers::is_reserved_identifier;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::types::{VizeMapping, VizeSubSpan};
use vize_carton::String;
use vize_carton::append;

#[derive(Default)]
struct BindingSpans {
    navigation: Vec<VizeSubSpan>,
    diagnostics: Vec<super::spread_reserved_props::SpreadRewriteSegment>,
}

enum TemplatePart {
    Text,
    Substitution(usize),
}

pub(crate) fn rewrite_reserved_template_binding(
    expression: &str,
    template_binding_access: &TemplateBindingAccess,
) -> Option<String> {
    if template_binding_access.has_instance_globals()
        && (template_binding_access.has_authored_instance_calls() || expression.contains('$'))
    {
        return super::instance_rewrite::rewrite(expression, template_binding_access).map(
            |rewrite| {
                vize_carton::profiler::global_profiler()
                    .record_counter("canon.instance_global_rewrite.output_buffers", 1);
                String::from(rewrite.code.as_str())
            },
        );
    }
    rewrite_binding(expression, template_binding_access, &mut None)
}

pub(super) fn rewrite_reserved_with_segments(
    expression: &str,
    bindings: &TemplateBindingAccess,
) -> Option<super::spread_reserved_props::BindingRewrite> {
    let mut spans = Some(BindingSpans::default());
    let code = rewrite_binding(expression, bindings, &mut spans)?;
    let spans = spans.unwrap_or_default();
    Some(super::spread_reserved_props::BindingRewrite {
        code,
        diagnostic_prefixes: spans.diagnostics,
        segments: spans
            .navigation
            .into_iter()
            .map(|span| super::spread_reserved_props::SpreadRewriteSegment {
                generated: span.gen_range,
                source: span.src_range,
            })
            .collect(),
    })
}

/// Compose the same rewrite with authored offsets. Synthetic receivers have no
/// source identity; their property keys and the unchanged expression suffix do.
pub(crate) fn map_rewritten_template_binding(
    ts: &str,
    mappings: &mut Vec<VizeMapping>,
    generated_start: usize,
    source_start: usize,
    expression: &str,
    bindings: &TemplateBindingAccess,
) {
    map_rewritten_binding_source(
        ts,
        mappings,
        generated_start..ts.len(),
        super::binding_mapping::BindingSource {
            expression,
            start: source_start,
            offsets: None,
        },
        bindings,
    );
}

pub(super) fn map_rewritten_binding_source(
    ts: &str,
    mappings: &mut Vec<VizeMapping>,
    generated: std::ops::Range<usize>,
    source: super::binding_mapping::BindingSource<'_>,
    bindings: &TemplateBindingAccess,
) {
    if bindings.has_instance_globals()
        && (bindings.has_authored_instance_calls() || source.expression.contains('$'))
    {
        if let Some(rewrite) = super::instance_rewrite::rewrite(source.expression, bindings) {
            super::binding_mapping::map_rewrite(
                ts, mappings, generated, &source, &rewrite, bindings,
            );
        }
    } else if let Some(rewrite) = rewrite_reserved_with_segments(source.expression, bindings) {
        super::binding_mapping::map_rewrite(ts, mappings, generated, &source, &rewrite, bindings);
    }
}

fn rewrite_binding(
    expression: &str,
    template_binding_access: &TemplateBindingAccess,
    spans: &mut Option<BindingSpans>,
) -> Option<String> {
    if !template_binding_access.has_reserved_bindings() {
        return None;
    }

    let bytes = expression.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    let mut output = String::with_capacity(expression.len());
    let mut changed = false;
    let mut copied_source = 0;
    let mut copied_generated = 0;
    let mut templates = Vec::new();

    while let Some(&current) = bytes.get(i) {
        if matches!(templates.last(), Some(TemplatePart::Text)) {
            let start = i;
            while let Some(&byte) = bytes.get(i) {
                i += 1;
                if byte == b'\\' {
                    i = (i + 1).min(len);
                } else if byte == b'`' {
                    templates.pop();
                    break;
                } else if byte == b'$' && bytes.get(i) == Some(&b'{') {
                    i += 1;
                    *templates.last_mut()? = TemplatePart::Substitution(0);
                    break;
                }
            }
            output.push_str(expression.get(start..i)?);
            continue;
        }

        if current == b'`' {
            templates.push(TemplatePart::Text);
            output.push('`');
            i += 1;
            continue;
        }

        if current == b'\'' || current == b'"' {
            let end = skip_quoted_literal(bytes, i);
            output.push_str(expression.get(i..end).unwrap_or_default());
            i = end;
            continue;
        }

        if let Some(end) = skip_comment(bytes, i) {
            output.push_str(expression.get(i..end)?);
            i = end;
            continue;
        }

        if current == b'/'
            && bytes
                .get(i + 1)
                .is_some_and(|next| *next != b'/' && *next != b'*')
            && starts_regex_literal(bytes, i)
        {
            let end = skip_regex_literal(bytes, i);
            output.push_str(expression.get(i..end).unwrap_or_default());
            i = end;
            continue;
        }

        if let Some(TemplatePart::Substitution(depth)) = templates.last_mut() {
            if current == b'{' {
                *depth += 1;
            } else if current == b'}' {
                if *depth == 0 {
                    *templates.last_mut()? = TemplatePart::Text;
                    output.push('}');
                    i += 1;
                    continue;
                }
                *depth -= 1;
            }
        }

        if is_identifier_start(current) {
            let start = i;
            i += 1;
            while bytes
                .get(i)
                .is_some_and(|byte| is_identifier_continue(*byte))
            {
                i += 1;
            }
            let ident = expression.get(start..i).unwrap_or_default();
            if is_reserved_identifier(ident)
                && !matches!(ident, "as" | "from" | "of")
                && let Some(receiver) = template_binding_access.receiver(ident)
                && !is_property_access(bytes, start)
                && !is_object_property_key(bytes, start, i)
                && !is_typescript_as_assertion_operator(bytes, start, i, ident)
            {
                // A `${` delimiter starts an expression, never an object member.
                let shorthand = !matches!(templates.last(), Some(TemplatePart::Substitution(0)))
                    && is_object_shorthand(bytes, start, i);
                if let Some(spans) = spans.as_mut() {
                    if copied_source < start {
                        spans.navigation.push(VizeSubSpan {
                            gen_range: copied_generated..output.len(),
                            src_range: copied_source..start,
                        });
                    }
                    let shorthand_prefix = if shorthand { ident.len() + 2 } else { 0 };
                    let key = output.len() + shorthand_prefix + receiver.len() + 2;
                    if shorthand {
                        spans.navigation.push(VizeSubSpan {
                            gen_range: output.len()..output.len() + ident.len(),
                            src_range: start..i,
                        });
                    }
                    spans
                        .diagnostics
                        .push(super::spread_reserved_props::SpreadRewriteSegment {
                            generated: output.len() + shorthand_prefix..key,
                            source: start..i,
                        });
                    spans.navigation.push(VizeSubSpan {
                        gen_range: key..key + ident.len(),
                        src_range: start..i,
                    });
                }
                if shorthand {
                    append!(output, "{ident}: {receiver}[\"{ident}\"]");
                } else {
                    append!(output, "{receiver}[\"{ident}\"]");
                }
                changed = true;
                copied_source = i;
                copied_generated = output.len();
            } else {
                output.push_str(ident);
            }
            continue;
        }

        let Some(ch) = expression.get(i..).and_then(|rest| rest.chars().next()) else {
            break;
        };
        output.push(ch);
        i += ch.len_utf8();
    }

    if let Some(spans) = spans.as_mut()
        && changed
        && copied_source < len
    {
        spans.navigation.push(VizeSubSpan {
            gen_range: copied_generated..output.len(),
            src_range: copied_source..len,
        });
    }

    let contextual = template_binding_access.contextual_reserved_bindings();
    if !contextual.is_empty() {
        let empty_scopes;
        let scopes = match template_binding_access.instance_summary() {
            Some(summary) => &summary.scopes,
            None => {
                empty_scopes = vize_semantic::ScopeChain::default();
                &empty_scopes
            }
        };
        if let Some(rewrite) = super::spread_reserved_props::rewrite_reserved_spread_references(
            output.as_str(),
            &contextual,
            scopes,
            template_binding_access.scope_id(),
        ) {
            if let Some(spans) = spans.as_mut() {
                let (segments, diagnostics) = if changed {
                    let first = spans
                        .navigation
                        .iter()
                        .map(|span| super::spread_reserved_props::SpreadRewriteSegment {
                            generated: span.gen_range.clone(),
                            source: span.src_range.clone(),
                        })
                        .collect::<Vec<_>>();
                    (
                        super::instance_rewrite::compose(&first, &rewrite.segments),
                        super::instance_rewrite::compose_diagnostic_prefixes(
                            &first,
                            &spans.diagnostics,
                            &rewrite.segments,
                            &rewrite.diagnostic_prefixes,
                        ),
                    )
                } else {
                    (rewrite.segments, rewrite.diagnostic_prefixes)
                };
                spans.diagnostics = diagnostics;
                spans.navigation = segments
                    .into_iter()
                    .map(|segment| VizeSubSpan {
                        gen_range: segment.generated,
                        src_range: segment.source,
                    })
                    .collect();
            }
            return Some(rewrite.code);
        }
    }
    changed.then_some(output)
}

fn skip_comment(bytes: &[u8], start: usize) -> Option<usize> {
    if bytes.get(start) != Some(&b'/') {
        return None;
    }
    match bytes.get(start + 1)? {
        b'/' => Some(
            bytes
                .get(start + 2..)?
                .iter()
                .position(|byte| matches!(byte, b'\r' | b'\n'))
                .map_or(bytes.len(), |offset| start + 2 + offset),
        ),
        b'*' => Some(
            bytes
                .get(start + 2..)?
                .windows(2)
                .position(|pair| pair == b"*/")
                .map_or(bytes.len(), |offset| start + 4 + offset),
        ),
        _ => None,
    }
}

fn skip_quoted_literal(bytes: &[u8], start: usize) -> usize {
    let Some(&quote) = bytes.get(start) else {
        return bytes.len();
    };
    let mut i = start + 1;
    while let Some(&current) = bytes.get(i) {
        i += 1;
        if current == b'\\' {
            i = (i + 1).min(bytes.len());
            continue;
        }
        if current == quote {
            break;
        }
    }
    i
}

fn skip_regex_literal(bytes: &[u8], start: usize) -> usize {
    let mut i = start + 1;
    let mut in_class = false;
    while let Some(&current) = bytes.get(i) {
        i += 1;
        if current == b'\\' {
            i = (i + 1).min(bytes.len());
            continue;
        }
        match current {
            b'[' => in_class = true,
            b']' => in_class = false,
            b'/' if !in_class => break,
            _ => {}
        }
    }
    while bytes.get(i).is_some_and(u8::is_ascii_alphabetic) {
        i += 1;
    }
    i
}

fn starts_regex_literal(bytes: &[u8], slash: usize) -> bool {
    let Some(prev) = previous_significant_byte(bytes, slash) else {
        return true;
    };
    matches!(
        prev,
        b'(' | b'{'
            | b'['
            | b','
            | b':'
            | b';'
            | b'='
            | b'?'
            | b'!'
            | b'&'
            | b'|'
            | b'+'
            | b'-'
            | b'*'
            | b'%'
            | b'^'
            | b'~'
            | b'<'
            | b'>'
    )
}

fn previous_significant_byte(bytes: &[u8], before: usize) -> Option<u8> {
    bytes
        .get(..before)
        .unwrap_or_default()
        .iter()
        .rev()
        .copied()
        .find(|b| !b.is_ascii_whitespace())
}

fn next_significant_byte(bytes: &[u8], after: usize) -> Option<u8> {
    bytes
        .get(after..)
        .unwrap_or_default()
        .iter()
        .copied()
        .find(|b| !b.is_ascii_whitespace())
}

fn is_property_access(bytes: &[u8], ident_start: usize) -> bool {
    previous_significant_byte(bytes, ident_start) == Some(b'.')
}

fn is_object_property_key(bytes: &[u8], ident_start: usize, ident_end: usize) -> bool {
    matches!(
        previous_significant_byte(bytes, ident_start),
        Some(b'{') | Some(b',')
    ) && next_significant_byte(bytes, ident_end) == Some(b':')
}

fn is_object_shorthand(bytes: &[u8], ident_start: usize, ident_end: usize) -> bool {
    matches!(
        previous_significant_byte(bytes, ident_start),
        Some(b'{') | Some(b',')
    ) && matches!(
        next_significant_byte(bytes, ident_end),
        Some(b'}') | Some(b',')
    )
}

fn is_typescript_as_assertion_operator(
    bytes: &[u8],
    ident_start: usize,
    ident_end: usize,
    ident: &str,
) -> bool {
    if ident != "as" {
        return false;
    }

    let Some(prev) = previous_significant_byte(bytes, ident_start) else {
        return false;
    };
    let Some(next) = next_significant_byte(bytes, ident_end) else {
        return false;
    };

    let expression_before_as = prev.is_ascii_alphanumeric()
        || matches!(prev, b'_' | b'$' | b')' | b']' | b'}' | b'\'' | b'"' | b'`');
    let type_after_as =
        is_identifier_start(next) || matches!(next, b'{' | b'[' | b'(' | b'\'' | b'"');

    expression_before_as && type_after_as
}

pub(super) const fn is_identifier_start(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'_' || byte == b'$'
}

pub(super) const fn is_identifier_continue(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}
