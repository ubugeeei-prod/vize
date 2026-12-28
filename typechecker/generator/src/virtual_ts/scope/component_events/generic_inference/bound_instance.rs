//! Bound instances of overloaded constructors.
//!
//! A constructor reaches `$EmitPropsFactory` through inference from its
//! construct signatures. Inference reads the last signature of an overloaded
//! type with its type parameters erased to their constraints, so the
//! intersection `(new () => A) & (new <T>(props: Props<T>) => B)` answers
//! `Props<unknown>`. vue-tsc constructs the component with the authored props,
//! `new Comp({ ... })`, which resolves the overloads and infers `T` with the
//! literal as its contextual argument.
//!
//! A usage's gate alias is `true` only for such a constructor: unmarked, whose
//! last signature requires props while another takes none. Only there does a
//! `new` expression construct the component, with the usage's own props
//! literal: the factory call's literal is checked against the erased parameter,
//! where a callback's parameter is `unknown` and a callback that names the
//! bound type is rejected.
//! The payload reads, in vue-tsc's order, the instance's listener prop, its
//! `$emit`, and then the chain every usage has.
//!
//! The generator cannot see the component's type, so the text is written for
//! every static component that is not imported from an SFC. TypeScript checks
//! each type node of it, also in a branch it does not take, so every node is
//! either a reference whose arguments the gate has already collapsed to ones
//! shared by the whole program, or an alias that is instantiated once per
//! component (`$ClosedEmit`, `ConstructorParameters`). Elsewhere the gate is
//! `false`: the factory call is the usual one, the `new` expression is untyped,
//! and no payload is derived.

use vize_carton::{String, append, cstr};
use vize_semantic::{
    Croquis, ScopeData, analysis::ComponentUsage, drawer::is_dynamic_component_alias,
};

/// Whether a usage writes the gate: a static target with a bound prop, only
/// single-line values and no spread, in a closed template, whose binding is not an SFC
/// import and is not narrowed by the usage's single-line guard. The answer depends on the
/// usage alone, so every listener of it reads the same.
pub(super) fn applies(
    ctx: &super::EmitInferenceContext<'_, '_>,
    usage: &ComponentUsage,
    full_guard: Option<&str>,
) -> bool {
    use super::super::emit_props_gate::{guard_reads, is_single_line};
    ctx.gated_inference
        && usage.spread_props.is_empty()
        && !is_dynamic_component_alias(usage.name.as_str())
        && usage.props.iter().any(|prop| prop.is_dynamic)
        && !imports_sfc(ctx.summary, ctx.component_ref)
        && usage
            .props
            .iter()
            .all(|prop| !prop.is_dynamic || prop.value.as_deref().is_none_or(is_single_line))
        && full_guard
            .is_none_or(|guard| is_single_line(guard) && !guard_reads(guard, ctx.component_ref))
}

/// `component_ref`'s root binding is a value import from a `.vue` module.
fn imports_sfc(summary: &Croquis, component_ref: &str) -> bool {
    let is_ident = |c: char| c == '_' || c == '$' || c.is_alphanumeric();
    summary.scopes.iter().any(|scope| {
        matches!(
            scope.data(),
            ScopeData::ExternalModule(module)
                if !module.is_type_only
                    && module.source.ends_with(".vue")
                    && module.exports.iter().any(|export| {
                        component_ref
                            .strip_prefix(export.local_name.as_str())
                            .is_some_and(|rest| !rest.starts_with(is_ident))
                    })
        )
    })
}

/// A standalone module has no shared `$ListenerArgs`, so it declares it
/// once when a usage may write the gate. A `:is` alias and
/// an SFC import used by its own name never do.
pub(in crate::virtual_ts::scope::component_events) fn append_module_aliases(
    ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
) {
    let candidate = vize_semantic::facts::component_usage_slice(summary)
        .iter()
        .any(|usage| {
            usage.spread_props.is_empty()
                && usage.events.iter().any(|event| !event.name_is_dynamic)
                && usage.props.iter().any(|prop| prop.is_dynamic)
                && !is_dynamic_component_alias(usage.name.as_str())
                && !imports_sfc(summary, usage.name.as_str())
        });
    if candidate {
        ts.push_str("type __vize_emit_listener<P, K extends string | number | symbol, R extends string | number | symbol> = P extends { [Q in K]?: (...args: infer A) => any } ? A : [R] extends [never] ? unknown[] : P extends { [Q in R]?: (...args: infer A) => any } ? A : unknown[];\n");
    }
}

/// Constructs the component with the usage's props literal, inside the usage's
/// own guard. The whole `new` expression is on one ignored line. When no
/// overload accepts the literal (an undeclared attribute, a required listener),
/// TypeScript still infers the signature it reports against.
pub(super) fn append_instance(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &super::EmitInferenceContext<'_, '_>,
    entries: &[super::InferenceEntry<'_>],
    (usage_idx, guard): (usize, Option<&str>),
) {
    let (indent, component, library) = (ctx.indent, ctx.component_ref, ctx.library);
    let closed =
        crate::virtual_ts::helpers::shared_types::CLOSED_EMIT.select(ctx.hoist_shared_preamble);
    let box_name = library.strip_suffix("library").unwrap_or(library);
    // Qualified, so that an authored type of the same name cannot shadow it.
    let parameters = cstr!("globalThis.ConstructorParameters<__vize_emit_ctor_{usage_idx}>");
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only gate; a component may have no construct signature.\n{indent}type __vize_emit_ctor_{usage_idx} = {closed}<typeof {component}> extends false ? typeof {component} : any; type __vize_emit_bound_{usage_idx} = {box_name}emit_props extends [] ? number extends {parameters}[\"length\"] ? false : 0 extends {parameters}[\"length\"] ? false : __vize_emit_ctor_{usage_idx} extends new () => any ? true : false : false;\n",
    );
    const IGNORE: &str = "// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.";
    let constructor = cstr!(
        "new (undefined as unknown as (__vize_emit_bound_{usage_idx} extends true ? typeof {component} : any))({{ "
    );
    match guard {
        Some(guard) => {
            let guard = crate::virtual_ts::expressions::isolate_incomplete_expression(guard);
            let guard = guard.as_str();
            append!(
                *ts,
                "{indent}const __vize_emit_instance_{usage_idx} = (void 0, () => {{\n{indent}  {IGNORE}\n{indent}  if ({guard}) return {constructor}",
            );
        }
        None => append!(
            *ts,
            "{indent}{IGNORE}\n{indent}const __vize_emit_instance_{usage_idx} = {constructor}",
        ),
    }
    for entry in entries {
        append!(*ts, "\"{}\": ", entry.name);
        crate::virtual_ts::expressions::append_prop_value(ts, entry.value());
        ts.push_str(", ");
    }
    ts.push_str("});\n");
    if guard.is_some() {
        append!(
            *ts,
            "{indent}  return undefined as never;\n{indent}}})();\n"
        );
    }
}

/// Writes the bound instance's payload, `never` when it has none, and returns what opens and closes the factory's own inference around them.
pub(super) fn append_args(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &super::EmitInferenceContext<'_, '_>,
    inferred_args: &str,
    usage_idx: usize,
) -> (String, String) {
    if !bound {
        return (String::default(), String::default());
    }
    use crate::virtual_ts::helpers::shared_types::{LISTENER_ARGS, SCOPED_EMIT_PROPS};
    let (indent, hoisted) = (ctx.indent, ctx.hoist_shared_preamble);
    let emit_props = SCOPED_EMIT_PROPS.select(hoisted);
    let listener = if hoisted {
        LISTENER_ARGS.select(true)
    } else {
        "__vize_emit_listener"
    };
    let mut key = String::default();
    if ctx.prop_key.starts_with('"') {
        key.push_str(ctx.prop_key);
    } else {
        crate::virtual_ts::helpers::push_ts_string_literal(&mut key, ctx.prop_key);
    }
    let raw = ctx.raw_prop_key;
    let gate = cstr!("__vize_emit_bound_{usage_idx} extends true ?");
    let keys = cstr!("{gate} {key} : never, {gate} {raw} : never");
    // The argument of a closed gate is the cheapest one for its helper.
    let member = |name: &str, closed: &str| {
        cstr!("({gate} (typeof __vize_emit_instance_{usage_idx})[\"{name}\"] : {closed})")
    };
    let (props, emit) = (member("$props", "never"), member("$emit", "{}"));
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only payloads of an instance that may lack the member.\n{indent}type {inferred_args}_props = {listener}<{props}, {keys}>; type {inferred_args}_emit = {listener}<{emit_props}<{emit}>, {keys}>;\n{indent}type {inferred_args}_bound = {gate} unknown[] extends {inferred_args}_props ? unknown[] extends {inferred_args}_emit ? never : {inferred_args}_emit : {inferred_args}_props : never;\n",
    );
    (
        cstr!("[{inferred_args}_bound] extends [never] ? "),
        cstr!(" : {inferred_args}_bound"),
    )
}
