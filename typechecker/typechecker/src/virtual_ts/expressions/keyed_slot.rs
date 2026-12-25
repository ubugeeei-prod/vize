//! Inference-only call of an authored, disjoint keyed slot resolver.
use super::{ComponentPropSource, props_literal::append_props_literal};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::{append, cstr};
use vize_semantic::analysis::ComponentUsage;

pub(crate) fn generate_keyed_slot_binding(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    (binding, component, name): (&str, &str, &str),
    access: &TemplateBindingAccess,
    indent: &str,
    source: ComponentPropSource<'_>,
) {
    let non_nullable = crate::virtual_ts::generated_names::lib("NonNullable");
    let fallback = "(props: unknown) => (name: string) => unknown";
    let resolver = cstr!(
        "0 extends (1 & typeof {component}) ? {fallback} : typeof {component} extends {{ readonly __vizeResolveSlot?: infer __F }} ? [{non_nullable}<__F>] extends [never] ? {fallback} : {non_nullable}<__F> extends (...args: any[]) => any ? {non_nullable}<__F> : {fallback} : {fallback}"
    );
    append!(
        *ts,
        "{indent}const {binding} = (undefined as unknown as ({resolver}))("
    );
    let narrowed_guard = usage.vif_guard.as_ref().map(|guard| {
        super::implied_guard::drop_implied_exclusions(guard)
            .unwrap_or_else(|| vize_carton::String::from(guard.as_str()))
    });
    let guard = narrowed_guard
        .as_ref()
        .map(|guard| super::incomplete::isolate_incomplete_expression(guard.as_str()));
    if let Some(guard) = &guard {
        let guard = guard.as_str();
        append!(*ts, "({guard}) ? ");
    }
    append_props_literal(ts, &mut Vec::new(), usage, access, source.inert(), indent);
    if guard.is_some() {
        ts.push_str(" : (undefined as unknown as never)");
    }
    append!(*ts, ")({name});\n");
}
