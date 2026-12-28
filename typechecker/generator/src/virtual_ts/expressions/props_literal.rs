//! The object literal that reproduces a component usage's authored props.
//!
//! Split out of [`super::generic_props_call`] so the same literal can be
//! assembled for the mapped prop checker and listener inference, and for the
//! unmapped slot resolver that instantiates the child's generic parameters
//! from the authored props (see `scope::slot_scope`). One builder keeps their
//! authored ordering and spread semantics identical.

use super::super::types::{VizeMapping, VizeSubSpan};
use super::component_prop_bindings::{
    collect_generated_class_bindings, collect_generated_named_bindings,
    overridden_component_binding,
};
use super::component_props::{ComponentPropSource, is_checkable_prop};
use super::prop_sources::append_prop_value;
use super::spread_reserved_props::rewrite_reserved_spread_references;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use prop_entry::append_prop_entry;
use vize_carton::append;
use vize_semantic::{
    ScopeChain, ScopeId,
    croquis::{ComponentUsage, SpreadProp},
};
use vize_shared_lib::ts;

pub(super) mod binding_read;
pub(crate) use binding_read::{flush as flush_binding_reads, reset as reset_binding_reads};
mod dynamic_names;
pub(crate) use dynamic_names::{
    append_camelized_key_alias, append_mapped_computed_prop_entry, dynamic_bind_value_range,
    is_dynamic_model_binding, is_dynamic_name_binding, model_value_range, name_source_range,
};
mod entry_marks;
mod prop_entry;
pub(crate) use entry_marks::{literal_carries_value, named_entry_marks};
pub(crate) use prop_entry::entry_sub_spans_with_synthetic_value_gaps as prop_entry_sub_spans_with_synthetic_value_gaps;
#[cfg(feature = "native")]
pub use prop_entry::key_sub_spans;
pub const NAMED_PROP_DIAGNOSTIC_MARKER: &str = "@ts-ignore Named prop diagnostics";

/// An inference-only argument uses the same authored ordering and lexical
/// spread binding authority as the mapped prop checker and slot resolver.
pub(crate) fn append_inference_props_literal(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) {
    append_props_literal(
        ts,
        &mut Vec::new(),
        usage,
        template_binding_access,
        source_context.inference_only(),
        expr_indent,
    );
}

/// Append the `{ … }` props literal for `usage`, returning its generated range.
///
/// Entries follow template order, because Vue 3 resolves an overlapping key by
/// source order (last binding wins), exactly as an object literal does.
/// Spreading first unconditionally would check `1` for the `count` of
/// `:count="1" v-bind="bag"`, a key the runtime takes from `bag` instead.
#[expect(
    clippy::redundant_closure_call,
    reason = "the ts! interpolation closure gives the emitted block a named writer"
)]
pub(crate) fn append_props_literal(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    usage: &ComponentUsage,
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) -> std::ops::Range<usize> {
    let scoped_access = template_binding_access.for_scope(usage.scope_id);
    let template_binding_access = &scoped_access;
    let literal_gen_start = ts.len();
    ts! { &mut *ts =>
        {
            #("\n")
            #{
                (|ts: &mut crate::virtual_ts::TextBuf| {

    // Listeners are props at runtime. Their separately checked handlers must
    // satisfy required `onFoo` keys without treating unknown listeners as
    // unknown props (that is controlled by checkUnknownEvents). Emit these
    // witnesses first so they cannot erase any authored prop value checks.
    for event in &usage.events {
        if !event.name_is_dynamic && !event.name.is_empty() {
            let handler = vize_carton::capitalize(&vize_carton::camelize(event.name.as_str()));
            append!(*ts, "{expr_indent}  ...{{}} as {{ ");
            super::super::helpers::push_ts_string_literal(ts, &vize_carton::cstr!("on{handler}"));
            ts.push_str(": never },\n");
        }
    }

    // Keep the ordinary dynamic-bind prepass for calls without models.
    // When a model shares this literal, interleave both computed forms.
    let ordered = source_context.aria_value_contract_index.is_some()
        && usage.props.iter().any(|prop| dynamic_names::is_dynamic_model_binding(source_context.template, prop));
    if !ordered && source_context.aria_value_contract_index.is_some() {
        for prop in &usage.props {
            if dynamic_names::is_dynamic_name_binding(source_context.template, prop) {
                dynamic_names::append_dynamic_name_entry(
                    ts, mappings, usage, prop, template_binding_access, source_context, expr_indent,
                );
            }
        }
    }

    let class_bindings = collect_generated_class_bindings(usage, template_binding_access);
    let merge_class_bindings = class_bindings.len() > 1;
    let mut emitted_merged_class = false;
    let style_bindings = collect_generated_named_bindings(usage, template_binding_access, "style");
    let merge_style_bindings = style_bindings.len() > 1;
    let mut emitted_merged_style = false;
    let mut spreads = usage.spread_props.iter().peekable();
    let marks = named_entry_marks(usage, (merge_class_bindings, merge_style_bindings));
    for (prop, marked) in usage.props.iter().zip(marks) {
        let dynamic_model = (source_context.aria_value_contract_index.is_some()
            || source_context.is_inference_only())
            && dynamic_names::is_dynamic_model_binding(source_context.template, prop);
        let dynamic_bind = ordered
            && dynamic_names::is_dynamic_name_binding(source_context.template, prop);
        if !dynamic_model && !dynamic_bind
            && (!is_checkable_prop(prop) || overridden_component_binding(usage, prop))
        {
            continue;
        }
        while let Some(spread) = spreads.next_if(|pending| pending.start < prop.start) {
            append_spread_entry(
                ts,
                mappings,
                spread,
                template_binding_access,
                usage.scope_id,
                source_context,
                expr_indent,
            );
        }

        if dynamic_bind {
            dynamic_names::append_dynamic_name_entry(
                ts,
                mappings,
                usage,
                prop,
                template_binding_access,
                source_context,
                expr_indent,
            );
            continue;
        }
        if dynamic_model {
            dynamic_names::append_computed_prop_entry(
                ts,
                mappings,
                usage.scope_id,
                prop,
                template_binding_access,
                source_context,
                expr_indent,
            );
            continue;
        }
        let (merge_bindings, bindings, emitted_merged) = if prop.name.as_str() == "style" {
            (
                merge_style_bindings,
                style_bindings.as_slice(),
                &mut emitted_merged_style,
            )
        } else {
            (
                merge_class_bindings,
                class_bindings.as_slice(),
                &mut emitted_merged_class,
            )
        };
        let rows = append_prop_entry(
            ts,
            mappings,
            prop,
            usage.name.as_str(),
            template_binding_access,
            source_context,
            expr_indent,
            merge_bindings,
            bindings,
            emitted_merged,
            marked == Some(true),
        );
        let Some(rows) = rows else {
            continue;
        };
        if !rows.merged && (!rows.ignored_primary || source_context.is_inference_only()) {
            source_context.record_prop_projection_with_receivers(usage, prop, rows.name, rows.value, (ts, false));
        } else if !rows.merged && prop.is_dynamic && prop.name.as_str() == "class" {
            // The `@ts-ignore` covers only the entry's first line. The bound
            // class's per-prop check owns every line of its value.
            source_context.record_merged_prop_echo(usage, prop, rows.value);
        }
        for (binding, value) in rows.merged_values {
            source_context.record_merged_prop_echo(usage, binding, value);
        }
    }
    for spread in spreads {
        append_spread_entry(
            ts,
            mappings,
            spread,
            template_binding_access,
            usage.scope_id,
            source_context,
            expr_indent,
        );
    }

                })(__ts);
            }
            #expr_indent
        }
    }
    literal_gen_start..ts.len()
}

/// Emit one `...expr` entry of the props literal, mapped back to its own
/// directive so an error *inside* the expression lands on the authored bytes.
fn append_spread_entry(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    spread: &SpreadProp,
    template_binding_access: &TemplateBindingAccess,
    usage_scope_id: ScopeId,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) {
    append!(*ts, "{expr_indent}  ...");
    let (gen_range, sub_spans) = append_spread_value(
        ts,
        spread.expression.as_str(),
        spread_expression_source_range(source_context, spread),
        template_binding_access,
        source_context.scopes,
        usage_scope_id,
    );
    ts.push_str(",\n");
    mappings.push(VizeMapping {
        gen_range,
        src_range: (source_context.offset + spread.start) as usize
            ..(source_context.offset + spread.end) as usize,
        sub_spans,
    });
}

/// Emit a spread expression with reserved prop names (`as`, `in`, ...)
/// read through their template bindings, plus the sub spans that map it back
/// to the authored expression.
pub(crate) fn append_spread_value(
    ts: &mut crate::virtual_ts::TextBuf,
    expression: &str,
    source_expression: Option<std::ops::Range<usize>>,
    template_binding_access: &TemplateBindingAccess,
    scopes: &ScopeChain,
    usage_scope_id: ScopeId,
) -> (std::ops::Range<usize>, Vec<VizeSubSpan>) {
    if let Some(rewritten) = rewrite_reserved_spread_references(
        expression,
        template_binding_access,
        scopes,
        usage_scope_id,
    ) {
        let gen_range = append_prop_value(ts, rewritten.code.as_str());
        let sub_spans = source_expression.map_or_else(Vec::new, |source| {
            rewritten
                .segments
                .into_iter()
                .map(|segment| VizeSubSpan {
                    gen_range: gen_range.start + segment.generated.start
                        ..gen_range.start + segment.generated.end,
                    src_range: source.start + segment.source.start
                        ..source.start + segment.source.end,
                })
                .collect()
        });
        return (gen_range, sub_spans);
    }
    let gen_range = append_prop_value(ts, expression);
    let sub_spans = source_expression.map_or_else(Vec::new, |source| {
        vec![VizeSubSpan {
            gen_range: gen_range.clone(),
            src_range: source,
        }]
    });
    (gen_range, sub_spans)
}

fn spread_expression_source_range(
    source_context: ComponentPropSource<'_>,
    spread: &SpreadProp,
) -> Option<std::ops::Range<usize>> {
    let source = source_context.template?;
    let raw = source.get(spread.start as usize..spread.end as usize)?;
    let relative_start = raw.rfind(spread.expression.as_str())?;
    let start = source_context.offset as usize + spread.start as usize + relative_start;
    Some(start..start + spread.expression.len())
}
