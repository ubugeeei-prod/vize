//! Retain a native constructor result separately from the full resolver call.

use crate::virtual_ts::expressions::{append_props_literal, constructor_inference};
use vize_carton::{String, append, cstr};
use vize_croquis::{Croquis, ScopeData, analysis::ComponentUsage};

mod arguments;

pub(super) fn applies(
    ctx: &super::EmitInferenceContext<'_, '_>,
    usage: &ComponentUsage,
    has_inference_prop: bool,
    dynamic_component: bool,
) -> bool {
    ctx.gated_inference
        && has_inference_prop
        && !dynamic_component
        && usage.spread_props.is_empty()
        && !imports_sfc(ctx.summary, ctx.component_ref)
}

fn imports_sfc(summary: &Croquis, component_ref: &str) -> bool {
    let is_ident = |c: char| c == '_' || c == '$' || c.is_alphanumeric();
    let root = component_ref
        .split(|c: char| !is_ident(c))
        .next()
        .unwrap_or_default();
    summary.scopes.iter().any(|scope| {
        matches!(scope.data(), ScopeData::ExternalModule(module)
            if !module.is_type_only && module.source.ends_with(".vue")
                && module.exports.iter().any(|export| export.local_name == root))
    })
}

/// The original factory and its contextual argument call are unchanged. Only
/// their return value is passed to the unconstrained pair constructor.
pub(super) fn append_gated_call(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    (indent, library, component_ref, emit_props): (&str, &str, &str, &str),
    (usage_idx, hoisted): (usize, bool),
) {
    if !bound {
        super::super::emit_props_gate::append_gated_call(
            ts,
            indent,
            library,
            component_ref,
            emit_props,
            (usage_idx, hoisted),
        );
        return;
    }
    let resolver = crate::virtual_ts::helpers::shared_types::EMIT_GATE_RESOLVER.select(hoisted);
    let input = crate::virtual_ts::helpers::shared_types::EMIT_GATE_INPUT.select(hoisted);
    let pair = constructor_inference::PAIR;
    append!(
        *ts,
        "{indent}const __vize_emit_factory_{usage_idx} = (undefined as unknown as {resolver}<{library}, typeof {component_ref}>)({component_ref}); const {emit_props} = {pair}((undefined as unknown as {input}<{library}, typeof {component_ref}, typeof __vize_emit_factory_{usage_idx}>)(",
    );
}

pub(super) fn append_guarded_factory(
    _bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    library: &str,
    component_ref: &str,
    (usage_idx, hoisted): (usize, bool),
) {
    super::super::emit_props_gate::append_guarded_factory(
        ts,
        indent,
        library,
        component_ref,
        (usage_idx, hoisted),
    );
}

pub(super) fn append_guarded_input(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    (indent, guard, library, component_ref): (&str, &str, &str, &str),
    (usage_idx, hoisted): (usize, bool),
) {
    if !bound {
        super::super::emit_props_gate::append_guarded_input(
            ts,
            indent,
            guard,
            library,
            component_ref,
            (usage_idx, hoisted),
        );
        return;
    }
    let input = crate::virtual_ts::helpers::shared_types::EMIT_GATE_INPUT.select(hoisted);
    let pair = constructor_inference::PAIR;
    append!(
        *ts,
        "{indent}if ({guard}) return {pair}((undefined as unknown as {input}<{library}, typeof {component_ref}, typeof __vize_emit_factory_{usage_idx}>)(",
    );
}

/// The second copy is an inert inference witness, with real callback context.
/// It stays inside the same existing guard arrow as the full factory call.
pub(super) fn append_call_close(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    ctx: &super::EmitInferenceContext<'_, '_>,
    usage: &ComponentUsage,
) {
    if !bound {
        append!(*ts, "{indent}}});\n");
        return;
    }
    let constructor = constructor_inference::constructor_type(ctx.component_ref);
    append!(
        *ts,
        "{indent}}}),\n{indent}// @ts-ignore Inference-only constructor argument; canonical props own diagnostics.\n{indent}new (undefined as unknown as {constructor})(",
    );
    append_props_literal(
        ts,
        &mut Vec::new(),
        usage,
        ctx.template_binding_access,
        ctx.source_context.constructor_inference(),
        indent,
    );
    ts.push_str("));\n");
}

pub(super) fn emitted(bound: bool, binding: &str) -> String {
    if bound {
        cstr!("{binding}.emitted")
    } else {
        String::from(binding)
    }
}

pub(super) fn args_frame(
    bound: bool,
    usage_idx: usize,
    ctx: &super::EmitInferenceContext<'_, '_>,
) -> (String, String) {
    if !bound {
        return (String::default(), String::default());
    }
    arguments::frame(usage_idx, ctx)
}
