//! Source-mapped slot payload literals shared by checking and inference.

use super::SlotOutlet;
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use crate::virtual_ts::{
    expressions::{
        ComponentPropSource, append_mapped_computed_prop_entry, append_prop_value,
        append_spread_value, generated_prop_span, prop_name_source_range, prop_value_source_range,
    },
    helpers::to_camel_case,
    types::{VizeMapping, VizeSubSpan},
};
use std::ops::Range;
use vize_carton::append;
use vize_semantic::ScopeId;
use vize_semantic::croquis::{PassedProp, SpreadProp};
use vize_shared_lib::ts;

enum SlotOutletLiteralEntry<'a> {
    Prop(&'a PassedProp),
    Spread(&'a SpreadProp),
}

impl SlotOutletLiteralEntry<'_> {
    const fn start(&self) -> u32 {
        match self {
            Self::Prop(prop) => prop.start,
            Self::Spread(spread) => spread.start,
        }
    }
}

#[expect(
    clippy::redundant_closure_call,
    reason = "the ts! interpolation closure gives the emitted block a named writer"
)]
pub(super) fn append_slot_outlet_literal(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    outlet: &SlotOutlet,
    payload_type: &str,
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    expr_indent: &str,
) -> Range<usize> {
    let literal_gen_start = ts.len();
    ts! { &mut *ts =>
        {
            #("\n")
            #{
                (|ts: &mut crate::virtual_ts::TextBuf| {

    let mut entries = Vec::with_capacity(outlet.props.len() + outlet.spread_props.len());
    entries.extend(outlet.props.iter().map(SlotOutletLiteralEntry::Prop));
    entries.extend(
        outlet
            .spread_props
            .iter()
            .map(SlotOutletLiteralEntry::Spread),
    );
    entries.sort_by_key(SlotOutletLiteralEntry::start);

    for entry in entries {
        match entry {
            SlotOutletLiteralEntry::Prop(prop) => {
                if prop.name_is_dynamic {
                    let Some(value) = prop.value.as_deref() else { continue; };
                    let Some(plan) = outlet.computed_values.get(&prop.start) else { continue; };
                    let value = if plan.repair {
                        // Keep this key present, but let the existing standalone
                        // emitter repair and map the unfinished authored value.
                        ("undefined as any", None)
                    } else {
                        (value.trim(), plan.mapped_range(source_context.offset))
                    };
                    append_mapped_computed_prop_entry(
                        ts, mappings, ScopeId::new(outlet.scope_id), prop,
                        (template_binding_access, source_context), value, expr_indent,
                    );
                    continue;
                }
                let Some(generated_value) = generated_prop_span(prop, template_binding_access)
                else {
                    continue;
                };
                let prop_src_start = (source_context.offset + prop.start) as usize;
                let prop_src_end = (source_context.offset + prop.end) as usize;
                append!(*ts, "{expr_indent}  ");
                let entry_gen_start = ts.len();
                let camel_prop_name = to_camel_case(prop.name.as_str());
                // Vue forwards `key` to the slot, and a declared slot may omit
                // it. A fresh `...({ "key": value })` is invisible to required
                // property checks (TS2741). Spreading a helper result keeps
                // `{ key: V }` in the checked props without an excess-property
                // error when the slot type has no `key`.
                let forwards_key = camel_prop_name == "key";
                if forwards_key {
                    ts.push_str("...__vizeSlotOutletKey(");
                }
                let key_gen_start = ts.len();
                if forwards_key {
                    ts.push_str("\"key\"");
                } else {
                    append!(*ts, "\"{camel_prop_name}\"");
                }
                let key_gen_end = ts.len();
                if forwards_key {
                    ts.push_str(", ");
                } else {
                    ts.push_str(": ");
                }
                let value_gen_range = append_prop_value(ts, generated_value.text.as_str());
                if forwards_key {
                    ts.push(')');
                }
                let entry_gen_end = if generated_value.omits_tail() {
                    generated_value.mapped_limit(value_gen_range.start)
                } else {
                    ts.len()
                };
                let value_span = if generated_value.omits_tail() {
                    value_gen_range.start..entry_gen_end
                } else {
                    value_gen_range
                };
                ts.push_str(",\n");
                mappings.push(VizeMapping {
                    gen_range: entry_gen_start..entry_gen_end,
                    src_range: prop_src_start..prop_src_end,
                    sub_spans: entry_sub_spans(
                        source_context,
                        prop,
                        key_gen_start..key_gen_end,
                        value_span,
                    ),
                });
            }
            SlotOutletLiteralEntry::Spread(spread) => {
                append!(
                    *ts,
                    "{expr_indent}  ...__vizeSlotOutletSpread<{payload_type}>()(",
                );
                let (gen_range, sub_spans) = append_spread_value(
                    ts,
                    spread.expression.as_str(),
                    spread_expression_source_range(source_context, spread),
                    template_binding_access,
                    source_context.scopes,
                    ScopeId::new(outlet.scope_id),
                );
                ts.push_str("),\n");
                mappings.push(VizeMapping {
                    gen_range,
                    src_range: (source_context.offset + spread.start) as usize
                        ..(source_context.offset + spread.end) as usize,
                    sub_spans,
                });
            }
        }
    }

                })(__ts);
            }
            #expr_indent
        }
    }
    literal_gen_start..ts.len()
}

fn entry_sub_spans(
    source_context: ComponentPropSource<'_>,
    prop: &PassedProp,
    key_gen_range: Range<usize>,
    value_gen_range: Range<usize>,
) -> Vec<VizeSubSpan> {
    let mut sub_spans = Vec::new();
    // Keep key and value spans independent when authored value text is synthetic.
    if let Some(name_src_range) = prop_name_source_range(source_context, prop) {
        sub_spans.push(VizeSubSpan {
            gen_range: key_gen_range,
            src_range: name_src_range,
        });
    }
    if let Some(value_src_range) = prop_value_source_range(source_context, prop) {
        sub_spans.push(VizeSubSpan {
            gen_range: value_gen_range,
            src_range: value_src_range,
        });
    }
    sub_spans
}

fn spread_expression_source_range(
    source_context: ComponentPropSource<'_>,
    spread: &SpreadProp,
) -> Option<Range<usize>> {
    let source = source_context.template?;
    let raw = source.get(spread.start as usize..spread.end as usize)?;
    let relative_start = raw.rfind(spread.expression.as_str())?;
    let source_start = source_context.offset as usize + spread.start as usize + relative_start;
    Some(source_start..source_start + spread.expression.len())
}
