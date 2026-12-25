//! Native functional slot names from the existing, props-instantiated call.
//!
//! The mapped props check already calls the actual generic export. Capture its
//! result and check names in that same lexical closure, without another props
//! copy, constructor, resolver call or constraint-only generic instantiation.

use super::component_props::ComponentPropSource;
use crate::virtual_ts::{
    TextBuf,
    helpers::shared_types::NATIVE_SLOT_CONTRACT,
    scope::{push_ts_single_quoted_literal, slot_navigation_source_range},
    template_binding_access::TemplateBindingAccess,
    types::{VizeMapping, VizeSubSpan},
};
use vize_carton::{String, cstr};
use vize_semantic::croquis::ComponentUsage;

pub(super) fn result_name(
    usage: &ComponentUsage,
    idx: usize,
    source: ComponentPropSource<'_>,
    bindings: &TemplateBindingAccess<'_>,
) -> Option<String> {
    if !usage
        .slots
        .iter()
        .any(|slot| slot_navigation_source_range(source.template, slot).is_some())
    {
        return None;
    }
    let base = cstr!("__vize_native_slot_check_{idx}");
    let mut name = base.clone();
    let mut suffix = 0usize;
    // Script-setup bindings are not all stored in ScopeChain. Reserve every
    // authored template read too, including undefined reads: introducing the
    // capture must neither shadow a real binding nor make a missing one valid.
    while source
        .scopes
        .iter()
        .any(|scope| scope.has_binding(name.as_str()))
        || bindings.reserves_generated_name(name.as_str())
        || source
            .template
            .is_some_and(|text| text.contains(name.as_str()))
    {
        suffix += 1;
        name = cstr!("{base}_{suffix}");
    }
    Some(name)
}

pub(super) fn append_capture(ts: &mut TextBuf, indent: &str, name: Option<&str>) {
    ts.push_str(indent);
    if let Some(name) = name {
        vize_shared_lib::emit_ts!(ts, "var {name} = ");
    }
}

pub(crate) fn append_native_slot_name_checks(
    ctx: &mut super::ComponentPropCheckContext<'_, '_>,
    usage: &ComponentUsage,
    idx: usize,
    component: &str,
    indent: &str,
) {
    if let Some(result) = result_name(usage, idx, ctx.source_context, ctx.template_binding_access) {
        append_checks(
            ctx.ts,
            ctx.mappings,
            usage,
            (component, result.as_str()),
            (ctx.source_context, ctx.hoist_shared_preamble),
            indent,
        );
    }
}

fn append_checks(
    ts: &mut TextBuf,
    mappings: &mut Vec<VizeMapping>,
    usage: &ComponentUsage,
    (component, result): (&str, &str),
    (source, hoist_shared_preamble): (ComponentPropSource<'_>, bool),
    indent: &str,
) {
    // Generated SFCs and native constructors keep their existing navigation
    // authority. Only a real functional return's known __ctx.slots closes the
    // extra check; void, never, any, unknown and missing providers remain open.
    // Batch modules instantiate the shared copy of this contract.
    let contract = if hoist_shared_preamble {
        let shared = NATIVE_SLOT_CONTRACT.select(true);
        cstr!("{shared}<typeof {component}, typeof {result}>")
    } else {
        cstr!(
            "0 extends (1 & typeof {component}) ? any : typeof {component} extends {{ readonly __vizeComponentMarker: true }} ? any : typeof {component} extends abstract new (...args: never[]) => unknown ? any : 0 extends (1 & typeof {result}) ? any : (typeof {result} extends infer R ? R extends {{ __ctx?: {{ slots: unknown }} }} ? R : never : never) extends infer N ? [N] extends [never] ? any : N extends {{ __ctx?: {{ slots: infer S }} }} ? 0 extends (1 & S) ? any : unknown extends S ? any : [S] extends [never] ? any : S : any : any"
        )
    };
    // One alias per usage, declared before its first slot: TypeScript checks
    // every conditional in a spelled contract, so each slot name indexes the
    // same alias instead of re-spelling and re-checking the whole contract.
    let mut declared = false;
    for slot in &usage.slots {
        let Some(range) = slot_navigation_source_range(source.template, slot) else {
            continue;
        };
        ts.push_str(indent);
        if !declared {
            declared = true;
            vize_shared_lib::emit_ts!(ts, "type {result}_slots = {contract}; ");
        }
        vize_shared_lib::emit_ts!(ts, "void (undefined as unknown as {result}_slots[");
        let start = ts.len();
        let name_range = push_ts_single_quoted_literal(ts, slot.name.as_str());
        let end = ts.len();
        ts.push_str("]);\n");
        let src_range =
            (source.offset as usize + range.start)..(source.offset as usize + range.end);
        mappings.push(VizeMapping {
            gen_range: start..end,
            src_range: src_range.clone(),
            sub_spans: vec![VizeSubSpan {
                gen_range: name_range,
                src_range,
            }],
        });
    }
}
