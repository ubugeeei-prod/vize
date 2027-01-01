//! Dynamic argument entries of a component's props literal (#13269).
//!
//! A dynamic argument is no static contract key (#2797), but at runtime it
//! is still a prop. Without it, `<Child :[propName]="value" />` reached the
//! whole-props check as `{}` and reported a required prop the binding
//! supplies. Each such binding is spread as `...{ [name]: value }`, so
//! TypeScript decides as vue-tsc does: a literal-typed name supplies and
//! checks its prop, while a `string` name supplies nothing required. As a
//! spread it raises no `TS1117`/`TS2783` against a static key of the same
//! name.
//!
//! Vue camelizes a prop key at runtime, so `:[name]` with `name: 'some-message'`
//! sets `someMessage`. A literal key therefore passes through a type-level
//! camelize, [`CAMELIZED_KEY_ALIAS`], when the camelized name is a prop of the
//! child; any other key stays the attribute Vue passes through as authored. The
//! checked call declares the alias after itself only when the usage has such a
//! binding, and a `string` name stays `string`.
//!
//! Like a `v-bind="bag"` spread, the entry owns its name and value
//! expressions: both are mapped to their authored bytes, and
//! `scope::component_prop_expressions` drops their bare `void (…)` copies.
//! Only the mapped props call (the one that owns the ARIA value contract)
//! carries ordinary bind entries. Dynamic models also supply the input to
//! inference-only copies, since a generic child can infer its slot payload
//! from that model's value.

use super::append_spread_value;
mod computed_comments;
mod computed_value;
use crate::virtual_ts::expressions::component_props::ComponentPropSource;
use crate::virtual_ts::expressions::prop_sources::prop_value_source_range;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::types::{VizeMapping, VizeSubSpan};
use computed_comments::SuppressionPolicy;
use computed_value::append_computed_value;
use vize_carton::append;
use vize_semantic::{
    ScopeId,
    croquis::{ComponentUsage, PassedProp},
};

/// The block-local camelize alias of the props call `$CamelizedPropKey_{idx}`.
const CAMELIZED_KEY_ALIAS: &str = "$CamelizedPropKey_";

/// Whether `prop` is an authored `v-bind:[name]="value"` (or `:[name]`).
pub(crate) fn is_dynamic_name_binding(template: Option<&str>, prop: &PassedProp) -> bool {
    prop.name_is_dynamic
        && prop.is_dynamic
        && prop.value.is_some()
        && template
            .and_then(|source| source.get(prop.start as usize..prop.end as usize))
            .is_some_and(|raw| raw.starts_with(":[") || raw.starts_with("v-bind:["))
}

/// A dynamic model contributes its computed input prop, but not a static
/// update listener. Keep it separate from dynamic v-bind's camelized spreads.
pub(crate) fn is_dynamic_model_binding(template: Option<&str>, prop: &PassedProp) -> bool {
    prop.name_is_dynamic
        && prop.is_dynamic
        && prop.value.is_some()
        && template
            .and_then(|source| source.get(prop.start as usize..prop.end as usize))
            .is_some_and(|raw| raw.starts_with("v-model:["))
}

/// Emit the actual contextual property instead of a spread: TypeScript
/// reports a mismatched value as TS2418 on its computed key, not TS2345 on
/// the entire component. The pinned Vue checker also keeps this key raw.
pub(crate) fn append_computed_prop_entry(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    scope_id: ScopeId,
    prop: &PassedProp,
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) {
    let Some(value) = prop.value.as_deref() else {
        return;
    };
    let source = (!source_context.is_inference_only())
        .then(|| model_value_range(source_context, prop))
        .flatten();
    append_computed_entry(
        ts,
        mappings,
        scope_id,
        prop,
        (template_binding_access, source_context),
        (value.trim(), source, SuppressionPolicy::Contained),
        expr_indent,
    );
}

/// Slot values carry the parser's actual authored value span; an incomplete
/// editor expression stays with the standalone repair owner.
pub(crate) fn append_mapped_computed_prop_entry(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    scope_id: ScopeId,
    prop: &PassedProp,
    (template_binding_access, source_context): (&TemplateBindingAccess, ComponentPropSource<'_>),
    (trimmed, value_source): (&str, Option<std::ops::Range<usize>>),
    expr_indent: &str,
) {
    append_computed_entry(
        ts,
        mappings,
        scope_id,
        prop,
        (template_binding_access, source_context),
        (trimmed, value_source, SuppressionPolicy::LeadingOptIn),
        expr_indent,
    );
}

fn append_computed_entry(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    scope_id: ScopeId,
    prop: &PassedProp,
    (template_binding_access, source_context): (&TemplateBindingAccess, ComponentPropSource<'_>),
    (trimmed, value_source, policy): (&str, Option<std::ops::Range<usize>>, SuppressionPolicy),
    expr_indent: &str,
) {
    use crate::virtual_ts::expressions::computed_payload_needs_repair;
    // A malformed authored expression must not poison the generated program.
    // Its standalone statement owns the existing editor repair and diagnostics.
    let name = prop.name.trim();
    let repair_name = computed_payload_needs_repair(
        name,
        template_binding_access,
        source_context.scopes,
        scope_id,
    );
    let (trimmed, value_source) = if computed_payload_needs_repair(
        trimmed,
        template_binding_access,
        source_context.scopes,
        scope_id,
    ) {
        ("undefined as any", None)
    } else {
        (trimmed, value_source)
    };
    append!(*ts, "{expr_indent}  ");
    let bracket_start = ts.len();
    ts.push('[');
    let name_source = (!repair_name && !source_context.is_inference_only())
        .then(|| name_source_range(source_context, prop))
        .flatten();
    let (name_range, mut sub_spans) = append_computed_value(
        ts,
        if repair_name {
            "undefined as any"
        } else {
            name
        },
        name_source.clone(),
        template_binding_access,
        source_context,
        scope_id,
        policy,
    );
    if !repair_name && crate::virtual_ts::expressions::prop_sources::ends_in_line_comment(name) {
        ts.push('\n');
    }
    let bracket_end = ts.len();
    ts.push(']');
    if let Some(source) = name_source {
        let key_source = source_context.offset as usize + prop.start as usize;
        // TS2418, TS2353 or TS2464 points at the opening bracket. Anchor it
        // at the directive prefix, keeping the key expression's own bytes.
        sub_spans.insert(
            0,
            VizeSubSpan {
                gen_range: bracket_start..name_range.start,
                src_range: key_source..key_source + 1,
            },
        );
        sub_spans.push(VizeSubSpan {
            gen_range: bracket_end..bracket_end + 1,
            src_range: source.end..source.end + 1,
        });
        mappings.push(VizeMapping {
            gen_range: bracket_start..ts.len(),
            src_range: source.start.saturating_sub(1)..source.end + 1,
            sub_spans,
        });
    }
    ts.push_str(": ");
    let before = mappings.len();
    let (gen_range, sub_spans) = append_computed_value(
        ts,
        trimmed,
        value_source.clone(),
        template_binding_access,
        source_context,
        scope_id,
        policy,
    );
    if let Some(src_range) = value_source {
        mappings.push(VizeMapping {
            gen_range,
            src_range,
            sub_spans,
        });
    }
    if let Some(mapping) = mappings.get_mut(before)
        && let Some(template) = source_context.template
    {
        rebase_entities(mapping, trimmed, template, source_context.offset as usize);
    }
    if crate::virtual_ts::expressions::prop_sources::ends_in_line_comment(trimmed) {
        ts.push('\n');
    }
    ts.push_str(",\n");
}

/// Append one spread entry per `v-bind:[name]="value"` of `usage`.
pub(super) fn append_dynamic_name_entry(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    usage: &ComponentUsage,
    prop: &PassedProp,
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) {
    let Some(idx) = source_context.aria_value_contract_index else {
        return;
    };
    let property_key = crate::virtual_ts::generated_names::lib("PropertyKey");
    let component = crate::virtual_ts::helpers::to_safe_identifier_fragment(usage.name.as_str());
    let Some(value) = prop.value.as_deref() else {
        return;
    };
    append!(
        *ts,
        "{expr_indent}  ...{{ [(undefined as unknown as <S extends {property_key}>(name: S) => S extends string ? {CAMELIZED_KEY_ALIAS}{idx}<S> extends keyof __{component}_Props_{idx} ? {CAMELIZED_KEY_ALIAS}{idx}<S> : S : S)("
    );
    append_mapped(
        ts,
        mappings,
        prop.name.as_str().trim(),
        name_source_range(source_context, prop),
        (template_binding_access, source_context, usage.scope_id),
    );
    ts.push_str(")]: ");
    let trimmed = value.trim();
    // The AST's decoded value may contain characters that are HTML entities
    // in the authored attribute. Use the same authenticated source window as
    // the computed model input, then rebase each projected expression fragment.
    let value_source = dynamic_bind_value_range(source_context, prop);
    let before = mappings.len();
    append_mapped(
        ts,
        mappings,
        trimmed,
        value_source,
        (template_binding_access, source_context, usage.scope_id),
    );
    if let Some(mapping) = mappings.get_mut(before)
        && let Some(template) = source_context.template
    {
        rebase_entities(mapping, trimmed, template, source_context.offset as usize);
        // The diagnostic lookup includes both ends and takes the first match.
        // An authenticated singleton entity has no adjacent fragment to mark
        // its end. Anchor that boundary before the compressed character, leaving
        // the ordinary byte affinity of unrelated shortened tokens intact.
        if let [only] = mapping.sub_spans.as_slice()
            && only.gen_range == mapping.gen_range
            && only.src_range == mapping.src_range
            && trimmed.chars().count() == 1
            && trimmed.len() < mapping.src_range.len()
            && ts.get(mapping.gen_range.clone()) == Some(trimmed)
        {
            let end = mapping.gen_range.end;
            let authored = mapping.src_range.end;
            mapping.sub_spans.insert(
                0,
                VizeSubSpan {
                    gen_range: end..end,
                    src_range: authored..authored,
                },
            );
        }
    }
    if crate::virtual_ts::expressions::prop_sources::ends_in_line_comment(trimmed) {
        ts.push('\n');
    }
    ts.push_str(" },\n");
}

/// Declare the camelize alias the dynamic keys of props call `idx` read, when
/// `usage` has one. Vue's `camelize` uppercases the character after each `-`.
pub(crate) fn append_camelized_key_alias(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    template: Option<&str>,
    idx: usize,
    indent: &str,
) {
    if !usage
        .props
        .iter()
        .any(|prop| is_dynamic_name_binding(template, prop))
    {
        return;
    }
    let capitalize = crate::virtual_ts::generated_names::lib("Capitalize");
    append!(
        *ts,
        "{indent}type {CAMELIZED_KEY_ALIAS}{idx}<S extends string> = S extends `${{infer H}}-${{infer C}}${{infer T}}` ? `${{H}}${{{capitalize}<C>}}${{{CAMELIZED_KEY_ALIAS}{idx}<T>}}` : S;\n"
    );
}

fn append_mapped(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    expression: &str,
    source: Option<std::ops::Range<usize>>,
    (template_binding_access, source_context, scope_id): (
        &TemplateBindingAccess,
        ComponentPropSource<'_>,
        ScopeId,
    ),
) {
    let (gen_range, sub_spans) = append_spread_value(
        ts,
        expression,
        source.clone(),
        template_binding_access,
        source_context.scopes,
        scope_id,
    );
    if let Some(src_range) = source {
        mappings.push(VizeMapping {
            gen_range,
            src_range,
            sub_spans,
        });
    }
}

/// The authored bytes of the `[name]` argument expression.
pub(crate) fn name_source_range(
    source_context: ComponentPropSource<'_>,
    prop: &PassedProp,
) -> Option<std::ops::Range<usize>> {
    let raw = source_context
        .template?
        .get(prop.start as usize..prop.end as usize)?;
    let open = raw.find('[')? + 1;
    // The parser already found the closing bracket. Match its argument
    // directly so a quoted ']' inside the expression cannot end it early.
    let argument = raw.get(open..)?;
    let trimmed = argument.trim_start();
    let name = prop.name.as_str().trim();
    if !trimmed.strip_prefix(name)?.trim_start().starts_with(']') {
        return None;
    }
    let start = source_context.offset as usize
        + prop.start as usize
        + open
        + (argument.len() - trimmed.len());
    Some(start..start + name.len())
}

/// Authenticate the actual ordinary computed binding value before suppressing
/// its standalone diagnostic owner. A decoded value may also occur verbatim
/// in the dynamic key; a search across the whole directive is not proof that
/// the match is the value.
pub(crate) fn dynamic_bind_value_range(
    context: ComponentPropSource<'_>,
    prop: &PassedProp,
) -> Option<std::ops::Range<usize>> {
    let value = prop.value.as_deref()?;
    let raw = context
        .template?
        .get(prop.start as usize..prop.end as usize)?;
    let key = name_source_range(context, prop)?;
    let key_end = key
        .end
        .checked_sub(context.offset as usize + prop.start as usize)?;
    let suffix = raw.get(key_end..)?.trim_start().strip_prefix(']')?;
    // Modifiers are part of the argument tail, not the value. Any explicit
    // assignment starts after the parser-authenticated closing bracket.
    let (_, assigned) = suffix.split_once('=')?;
    let assigned = assigned.trim_start();
    let value_base = context.offset as usize + prop.end as usize - assigned.len();
    let (authored, base) = match assigned.chars().next()? {
        quote @ ('\"' | '\'') => (
            assigned.strip_prefix(quote)?.strip_suffix(quote)?,
            value_base + 1,
        ),
        _ => (assigned, value_base),
    };
    let leading = value.len() - value.trim_start().len();
    let end = leading + value.trim().len();
    let span = vize_parser::patterns::attribute_source_span(
        authored,
        value,
        oxc_span::Span::new(leading as u32, end as u32),
    )?;
    Some(base + span.start as usize..base + span.end as usize)
}

/// Keep the exact attribute bytes even when the parser decoded an entity.
pub(crate) fn model_value_range(
    context: ComponentPropSource<'_>,
    prop: &PassedProp,
) -> Option<std::ops::Range<usize>> {
    let value = prop.value.as_deref()?;
    let leading = value.len() - value.trim_start().len();
    let end = leading + value.trim().len();
    if let Some(range) = prop_value_source_range(context, prop) {
        return Some(range.start + leading..range.start + end);
    }
    let raw = context
        .template?
        .get(prop.start as usize..prop.end as usize)?;
    let quote = raw
        .chars()
        .next_back()
        .filter(|c| matches!(c, '"' | '\''))?;
    let (_, authored) = raw.strip_suffix(quote)?.rsplit_once(quote)?;
    let span = vize_parser::patterns::attribute_source_span(
        authored,
        value,
        oxc_span::Span::new(leading as u32, end as u32),
    )?;
    let base = context.offset as usize + prop.end as usize - 1 - authored.len();
    Some(base + span.start as usize..base + span.end as usize)
}

/// Split unchanged runs around entities. Rewritten bindings already have
/// their own generated ranges and need only their authored endpoints rebased.
fn rebase_entities(mapping: &mut VizeMapping, decoded: &str, template: &str, offset: usize) {
    let base = mapping.src_range.start;
    let Some(raw) = template.get(base - offset..mapping.src_range.end - offset) else {
        return;
    };
    if raw == decoded {
        return;
    }
    let offsets = vize_semantic::drawer::AuthoredSourceOffsets::attribute(raw);
    let authored = |at: usize| base + offsets.offset(at as u32) as usize;
    let mut spans = Vec::new();
    for span in &mapping.sub_spans {
        let start = span.src_range.start - base;
        let end = if span.src_range == mapping.src_range {
            decoded.len()
        } else {
            span.src_range.end - base
        };
        let Some(text) = decoded.get(start..end) else {
            continue;
        };
        let mut run = start;
        if span.gen_range.len() == text.len() {
            for (index, ch) in text.char_indices() {
                let at = start + index;
                let after = at + ch.len_utf8();
                if authored(after) - authored(at) == ch.len_utf8() {
                    continue;
                }
                for part in [run..at, at..after] {
                    if !part.is_empty() {
                        let generated = span.gen_range.start + (part.start - start);
                        spans.push(VizeSubSpan {
                            gen_range: generated..generated + part.len(),
                            src_range: authored(part.start)..authored(part.end),
                        });
                    }
                }
                run = after;
            }
        }
        if run < end {
            spans.push(VizeSubSpan {
                gen_range: span.gen_range.start + (run - start)..span.gen_range.end,
                src_range: authored(run)..authored(end),
            });
        }
    }
    mapping.sub_spans = spans;
}
