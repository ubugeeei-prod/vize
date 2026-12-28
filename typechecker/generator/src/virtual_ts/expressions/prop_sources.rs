//! Authored source ranges and generated values for component prop checks.
//!
//! These helpers translate one passed prop into the pieces check emission
//! needs: the escaped or rewritten generated value, the authored
//! attribute-name range that anchors child prop-type errors (matching
//! vue-tsc), and the authored value range that anchors errors inside the
//! bound expression.

use super::binding_mapping::BindingSource;
use super::component_props::ComponentPropSource;
use super::incomplete::{IsolatedExpression, isolate_incomplete_expression};
use super::reserved_props::rewrite_reserved_template_binding;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use oxc_allocator::Allocator;
use oxc_ast::ast::Expression;
use oxc_parser::Parser;
use oxc_span::SourceType;
use std::borrow::Cow;
use std::ops::Range;
use vize_carton::String;
use vize_semantic::croquis::PassedProp;
use vize_semantic::drawer::{strip_js_comments, strip_js_comments_with_offsets};
use vize_shared_lib::ts;

fn push_ts_string_literal(out: &mut impl crate::virtual_ts::TsText, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out.push('"');
}

pub(crate) struct PropSpan<'a> {
    pub(crate) text: String,
    mapped_start: usize,
    mapped_len: usize,
    binding_source: Option<PropBindingSource<'a>>,
}

struct PropBindingSource<'a> {
    expression: Cow<'a, str>,
    trimmed: Range<usize>,
    offsets: Option<Vec<u32>>,
}

impl PropSpan<'_> {
    pub(crate) fn plain(text: String) -> Self {
        let mapped_len = text.len();
        Self {
            text,
            mapped_start: 0,
            mapped_len,
            binding_source: None,
        }
    }

    /// Whether the value is a repair of an unfinished one.
    pub(crate) fn is_repaired(&self) -> bool {
        self.mapped_start != 0
    }

    pub(crate) fn mapped_limit(&self, value_start: usize) -> usize {
        value_start + self.mapped_start + self.mapped_len
    }

    pub(crate) fn omits_tail(&self) -> bool {
        self.mapped_start + self.mapped_len < self.text.len()
    }

    /// Map only this actual value. Inference copies own their separate ranges.
    pub(crate) fn map_instance_binding(
        &self,
        ts: &str,
        mappings: &mut Vec<crate::virtual_ts::VizeMapping>,
        generated: Range<usize>,
        authored_start: usize,
        bindings: &TemplateBindingAccess,
    ) -> bool {
        let Some(source) = &self.binding_source else {
            return false;
        };
        let (start, offsets) = if let Some(offsets) = &source.offsets {
            let Some(offsets) = offsets.get(source.trimmed.clone()) else {
                return true;
            };
            (authored_start, Some(offsets))
        } else {
            (authored_start + source.trimmed.start, None)
        };
        super::reserved_props::map_rewritten_binding_source(
            ts,
            mappings,
            generated,
            BindingSource {
                expression: source
                    .expression
                    .get(source.trimmed.clone())
                    .unwrap_or_default(),
                start,
                offsets,
            },
            bindings,
        );
        true
    }
}

/// Exact fragments for an ordinary dynamic prop whose comments were elided.
pub(super) fn append_prop_value_sub_spans(
    sub_spans: &mut Vec<crate::virtual_ts::VizeSubSpan>,
    prop: &PassedProp,
    generated: Range<usize>,
    authored: Range<usize>,
    emitted: &str,
) {
    if prop.is_dynamic
        && generated.len() < authored.len()
        && let Some(source) = prop.value.as_deref()
        && let Some(value) = emitted.get(generated.clone())
    {
        let spans = super::comment_spans::stripped_comment_sub_spans(
            source,
            authored.start,
            value,
            generated.start,
            true,
        );
        // Point diagnostics use the first matching fragment. Keep the entire
        // value after those fragments so type-aware lint can still bind the
        // complete expression, including multiline arrow functions.
        sub_spans.extend(spans);
    }
    sub_spans.push(crate::virtual_ts::VizeSubSpan {
        gen_range: generated,
        src_range: authored,
    });
}

pub(crate) fn generated_prop_value(
    prop: &PassedProp,
    template_binding_access: &TemplateBindingAccess,
) -> Option<String> {
    generated_prop_span(prop, template_binding_access).map(|span| span.text)
}

pub(crate) fn generated_prop_span<'a>(
    prop: &'a PassedProp,
    template_binding_access: &TemplateBindingAccess,
) -> Option<PropSpan<'a>> {
    generated_prop_span_with_comment_policy(prop, template_binding_access, false)
}

/// Preserve authored TypeScript directives only in copies that own diagnostics.
/// The marker is a cheap retention candidate, never a suppression decision:
/// TypeScript still decides whether it is an actual comment or a string value.
pub(crate) fn generated_diagnostic_prop_span<'a>(
    prop: &'a PassedProp,
    template_binding_access: &TemplateBindingAccess,
) -> Option<PropSpan<'a>> {
    let preserve = prop.is_dynamic
        && prop.value.as_ref().is_some_and(|value| {
            value.contains("@ts-ignore") || value.contains("@ts-expect-error")
        });
    generated_prop_span_with_comment_policy(prop, template_binding_access, preserve)
}

pub(crate) fn generated_prop_span_preserving_comments<'a>(
    prop: &'a PassedProp,
    template_binding_access: &TemplateBindingAccess,
) -> Option<PropSpan<'a>> {
    generated_prop_span_with_comment_policy(prop, template_binding_access, true)
}

fn generated_prop_span_with_comment_policy<'a>(
    prop: &'a PassedProp,
    template_binding_access: &TemplateBindingAccess,
    preserve_comments: bool,
) -> Option<PropSpan<'a>> {
    if !prop.is_dynamic {
        let mut value = crate::virtual_ts::TextBuf::default();
        if let Some(static_value) = prop.value.as_ref() {
            if prop.name == "style" {
                ts! { &mut value =>
                    {
                        #{
                            for (key, entry) in vize_ast::parse_inline_style(static_value) {
                                push_ts_string_literal(__ts, key.as_str());
                                __ts.push(':');
                                push_ts_string_literal(__ts, entry.as_str());
                                __ts.push(',');
                            }
                        }
                    }
                }
            } else {
                push_ts_string_literal(&mut value, static_value.as_str());
            }
        } else {
            value.push_str("true");
        }
        return Some(PropSpan::plain(value.into_compact()));
    }

    let raw_value = prop.value.as_ref()?.as_str();
    let value = if preserve_comments {
        Cow::Borrowed(raw_value)
    } else {
        strip_js_comments(raw_value)
    };
    let trimmed_value = value.as_ref().trim();
    let rewritten_value = rewrite_reserved_template_binding(trimmed_value, template_binding_access);
    let maps_instance_binding = rewritten_value.is_some()
        && template_binding_access.has_instance_globals()
        && (template_binding_access.has_authored_instance_calls() || trimmed_value.contains('$'));
    let raw = rewritten_value
        .as_ref()
        .map_or_else(|| value.as_ref(), |rewritten| rewritten.as_str());
    let mut span = match isolate_incomplete_expression(raw) {
        IsolatedExpression::Borrowed(text) => PropSpan::plain(String::from(text)),
        IsolatedExpression::Owned {
            text,
            mapped_start,
            mapped_len,
        } => PropSpan {
            text,
            mapped_start,
            mapped_len,
            binding_source: None,
        },
    };
    if maps_instance_binding {
        // Keep the producer's input so mapping never guesses from generated
        // text. Offset allocation is needed only for an actual rewrite whose
        // comments were removed; ordinary and disabled values retain no plan.
        let (expression, offsets) = if matches!(value, Cow::Owned(_)) {
            strip_js_comments_with_offsets(raw_value)
        } else {
            (value, None)
        };
        let trimmed = expression.trim();
        let trim_start = expression.len() - expression.trim_start().len();
        let trim_end = trim_start + trimmed.len();
        span.binding_source = Some(PropBindingSource {
            expression,
            trimmed: trim_start..trim_end,
            offsets,
        });
    }
    if preserve_comments && ends_in_line_comment(span.text.as_str()) {
        // Generated delimiters must not become part of an authored comment.
        // Keep this synthetic tail outside the existing authored mapping.
        span.text.push('\n');
    }
    Some(span)
}

pub(crate) fn ends_in_line_comment(value: &str) -> bool {
    if !value.contains("//") {
        return false;
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, value, SourceType::ts()).parse();
    let terminal = |comments: &[oxc_ast::ast::Comment], end| {
        comments.iter().any(|comment| {
            matches!(comment.kind, oxc_ast::ast::CommentKind::Line)
                && comment.span.end as usize == end
        })
    };
    if terminal(&parsed.program.comments, value.len()) {
        return true;
    }
    // A value beginning with an object literal or anonymous function is not a
    // valid standalone program. Retry in expression context so the parser
    // observes its terminal comment instead of stopping at the brace.
    let wrapped = vize_carton::cstr!("({value}\n)");
    let parsed = Parser::new(&allocator, wrapped.as_str(), SourceType::ts()).parse();
    terminal(&parsed.program.comments, value.len() + 1)
}

/// Append one generated prop value and return its range without synthetic
/// grouping bytes.
///
/// A top-level sequence needs grouping wherever a prop value sits beside
/// comma-delimited generated syntax (a declaration, object property, array
/// element, or spread). OXC distinguishes that shape from commas nested in a
/// call, array, object, or already-parenthesized sequence. The cheap byte check
/// only skips parsing expressions that cannot possibly be sequences.
pub(crate) fn append_prop_value(ts: &mut crate::virtual_ts::TextBuf, value: &str) -> Range<usize> {
    let needs_grouping = value.as_bytes().contains(&b',') && is_top_level_sequence(value);
    if needs_grouping {
        ts.push('(');
    }
    let value_start = ts.len();
    ts.push_str(value);
    let value_end = ts.len();
    if needs_grouping {
        if ends_in_line_comment(value) {
            ts.push('\n');
        }
        ts.push(')');
    }
    value_start..value_end
}

fn is_top_level_sequence(value: &str) -> bool {
    let allocator = Allocator::default();
    matches!(
        Parser::new(&allocator, value, SourceType::ts()).parse_expression(),
        Ok(Expression::SequenceExpression(_))
    )
}

pub(crate) fn prop_value_source_range(
    source_context: ComponentPropSource<'_>,
    prop: &PassedProp,
) -> Option<std::ops::Range<usize>> {
    let source = source_context.template?;
    let value = prop.value.as_ref()?.as_str();
    let prop_start = prop.start as usize;
    let prop_end = prop.end as usize;
    let raw_prop = source.get(prop_start..prop_end)?;
    if let Some(relative_start) = rfind_trailing(raw_prop, value) {
        let source_start = source_context.offset as usize + prop_start + relative_start;
        return Some(source_start..source_start + value.len());
    }
    // A same-name binding has no authored value; the retained prop value is
    // the parser's camelized static argument, whose complete token owns it.
    if !prop.is_dynamic || prop.name_is_dynamic || raw_prop.contains('=') {
        return None;
    }
    let argument = raw_prop
        .strip_prefix("v-bind:")
        .or_else(|| raw_prop.strip_prefix(':'))
        .or_else(|| raw_prop.strip_prefix('.'))?
        .split('.')
        .next()?;
    if argument != prop.name.as_str()
        || super::super::helpers::to_camel_case(argument).as_str() != value
    {
        return None;
    }
    prop_name_source_range(source_context, prop)
}

/// `haystack.rfind(needle)`. An attribute value usually ends the attribute or
/// precedes its closing quote, and no later start fits after those two.
fn rfind_trailing(haystack: &str, needle: &str) -> Option<usize> {
    if haystack.ends_with(needle) {
        return Some(haystack.len() - needle.len());
    }
    if let Some(head) = haystack.get(..haystack.len().saturating_sub(1))
        && head.ends_with(needle)
    {
        return Some(head.len() - needle.len());
    }
    haystack.rfind(needle)
}

/// The authored token a prop-type diagnostic anchors at — `msg` inside
/// `:msg="expr"`, `v-bind:msg="expr"` or `msg="text"`, `title` inside
/// `v-model:title="expr"`, and the directive itself for an argument-less
/// `v-model="expr"`.
///
/// vue-tsc anchors prop-type diagnostics at that token, so the synthetic check
/// identifier maps here for byte-identical positions.
pub(crate) fn prop_name_source_range(
    source_context: ComponentPropSource<'_>,
    prop: &PassedProp,
) -> Option<std::ops::Range<usize>> {
    let source = source_context.template?;
    let prop_start = prop.start as usize;
    let raw_prop = source.get(prop_start..prop.end as usize)?;
    let name_region = raw_prop.split('=').next().unwrap_or(raw_prop);
    let name = prop.name.as_str();
    let (prefix_len, token_len) = anchor_token(name_region, name)?;
    let source_start = source_context.offset as usize + prop_start + prefix_len;
    Some(source_start..source_start + token_len)
}

/// Byte offset of the anchor token inside `name_region` (the attribute text up
/// to `=`) and its length.
///
/// The authored name sits right after the binding prefix; matching there
/// (instead of searching) keeps names like `bind` from anchoring inside
/// `v-bind:` and modifiers like `.sync` from stealing the match.
fn anchor_token(name_region: &str, name: &str) -> Option<(usize, usize)> {
    // An argument-less `v-model` binds `modelValue`, a name that appears
    // nowhere in the source, so there is no argument token to anchor to.
    // vue-tsc anchors at the directive itself; before #3462 the missing match
    // fell all the way back to the bound expression. `v-model:title` keeps
    // anchoring at `title`, which already agreed with vue-tsc byte for byte.
    const V_MODEL: &str = "v-model";
    if name_region == V_MODEL || name_region.starts_with("v-model.") {
        return Some((0, V_MODEL.len()));
    }
    for prefix in ["v-bind:", "v-model:"] {
        if let Some(rest) = name_region.strip_prefix(prefix) {
            return rest.starts_with(name).then_some((prefix.len(), name.len()));
        }
    }
    if let Some(rest) = name_region.strip_prefix(':') {
        return rest.starts_with(name).then_some((1, name.len()));
    }
    if name_region.starts_with(name) {
        return Some((0, name.len()));
    }
    Some((name_region.find(name)?, name.len()))
}

#[expect(clippy::string_slice, reason = "tests assert by panicking")]
#[cfg(test)]
mod tests {
    use super::{anchor_token, append_prop_value, rfind_trailing};

    mod instance_bindings;

    #[test]
    fn groups_only_unparenthesized_top_level_sequences() {
        let cases = [
            ("void 0, callback", "(void 0, callback)", 1..17),
            ("(void 0, callback)", "(void 0, callback)", 0..18),
            ("invoke(value, other)", "invoke(value, other)", 0..20),
            ("[value, other]", "[value, other]", 0..14),
        ];

        for (source, expected, expected_range) in cases {
            let mut generated = crate::virtual_ts::TextBuf::default();
            let range = append_prop_value(&mut generated, source);
            assert_eq!(generated, expected, "unexpected grouping for `{source}`");
            assert_eq!(range, expected_range, "unexpected range for `{source}`");
            assert_eq!(&generated[range], source);
        }
    }

    #[test]
    fn trailing_value_search_matches_rfind() {
        for haystack in [
            "",
            "a",
            ":msg=\"value\"",
            ":msg=\"value\"value",
            "x=\"\"",
            "x=\"a\"\"",
            "v=\"雪\"",
            "v=\"雪",
            "aaaa",
            "ab\"",
        ] {
            for needle in [
                "",
                "a",
                "aa",
                "value",
                "\"",
                "a\"",
                "雪",
                "雪\"",
                "value\"value",
                "zz",
            ] {
                assert_eq!(
                    rfind_trailing(haystack, needle),
                    haystack.rfind(needle),
                    "{haystack:?} {needle:?}"
                );
            }
        }
    }

    #[test]
    fn prop_anchor_tokens_match_the_authored_binding() {
        assert_eq!(anchor_token("msg", "msg"), Some((0, 3)));
        assert_eq!(anchor_token(":msg", "msg"), Some((1, 3)));
        assert_eq!(anchor_token("v-bind:msg", "msg"), Some((7, 3)));
        // An argument-less `v-model` anchors at the directive, with or without
        // modifiers; a named one anchors at its argument.
        assert_eq!(anchor_token("v-model", "modelValue"), Some((0, 7)));
        assert_eq!(anchor_token("v-model.lazy", "modelValue"), Some((0, 7)));
        assert_eq!(anchor_token("v-model:title", "title"), Some((8, 5)));
        assert_eq!(anchor_token("v-model:title.trim", "title"), Some((8, 5)));
        // `bind` must not anchor inside the `v-bind:` prefix.
        assert_eq!(anchor_token("v-bind:bind", "bind"), Some((7, 4)));
        assert_eq!(anchor_token(":bind", "bind"), Some((1, 4)));
    }
}
