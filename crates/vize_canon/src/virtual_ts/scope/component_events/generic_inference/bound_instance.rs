//! Bound instances of overloaded constructors.
//!
//! A constructor reaches `$EmitPropsFactory` through inference from its
//! construct signatures. Inference reads the last signature of an overloaded
//! type with its type parameters erased to their constraints, so the
//! intersection `(new () => A) & (new <T>(props: Props<T>) => B)` answers
//! `Props<unknown>`. vue-tsc constructs the component with the bound props
//! instead, which resolves the overloads and infers `T` from them.
//!
//! A usage's gate alias is `true` only for such a constructor: unmarked, whose
//! last signature requires props while another takes none. The emit-props call
//! then returns the type of its own props literal, a `new` expression
//! constructs the component with that value, and the payload reads, in
//! vue-tsc's order, the instance's listener prop, its `$emit`, and then the
//! chain every usage has.
//!
//! The generator cannot see the component's type, so the text is written for
//! every static component that is not imported from an SFC. TypeScript checks
//! each type node of it, also in a branch it does not take, so every node is
//! either a reference whose arguments the gate has already collapsed to ones
//! shared by the whole program, or an alias that is instantiated once per
//! component (`$ClosedEmit`, `ConstructorParameters`). Elsewhere the gate is
//! `false`: the call keeps its usual callee and literal, the `new` expression
//! is untyped, and no payload is derived.

use vize_carton::{String, append, cstr};
use vize_croquis::{
    Croquis, ScopeData, analysis::ComponentUsage, drawer::is_dynamic_component_alias,
};

/// Whether a usage writes the gate: a static target with a bound prop, only
/// single-line values and no spread, in a closed template, whose binding is not an SFC
/// import and is not narrowed by the usage's guard. The answer depends on the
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
        && full_guard.is_none_or(|guard| !guard_reads(guard, ctx.component_ref))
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

/// A standalone module has no shared `$PropsSelector` and `$ListenerArgs`, so
/// it declares the two once when a usage may write the gate. A `:is` alias and
/// an SFC import used by its own name never do.
pub(in crate::virtual_ts::scope::component_events) fn append_module_aliases(
    ts: &mut crate::virtual_ts::TextBuf,
    summary: &Croquis,
) {
    let candidate = vize_croquis::facts::component_usage_slice(summary)
        .iter()
        .any(|usage| {
            usage.spread_props.is_empty()
                && usage.events.iter().any(|event| !event.name_is_dynamic)
                && usage.props.iter().any(|prop| prop.is_dynamic)
                && !is_dynamic_component_alias(usage.name.as_str())
                && !imports_sfc(summary, usage.name.as_str())
        });
    if candidate {
        ts.push_str("type __vize_emit_capture<P> = <A extends globalThis.Partial<P> & globalThis.Record<string, unknown>>(props: A) => A;\ntype __vize_emit_listener<P, K extends string | number | symbol, R extends string | number | symbol> = P extends { [Q in K]?: (...args: infer A) => any } ? A : [R] extends [never] ? unknown[] : P extends { [Q in R]?: (...args: infer A) => any } ? A : unknown[];\n");
    }
}

/// The gate and capture aliases. Their constraint and index errors, which a
/// component without constructor parameters raises, are on the ignored line.
fn append_gate(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    (library, component): (&str, &str),
    (usage_idx, hoisted): (usize, bool),
) {
    use crate::virtual_ts::helpers::shared_types::{CLOSED_EMIT, PROPS_SELECTOR};
    let closed = CLOSED_EMIT.select(hoisted);
    let selector = if hoisted {
        PROPS_SELECTOR.select(true)
    } else {
        "__vize_emit_capture"
    };
    let box_name = library.strip_suffix("library").unwrap_or(library);
    // Qualified, so that an authored type of the same name cannot shadow it.
    let parameters = cstr!("globalThis.ConstructorParameters<__vize_emit_ctor_{usage_idx}>");
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only gate.\n{indent}type __vize_emit_ctor_{usage_idx} = {closed}<typeof {component}> extends false ? typeof {component} : any; type __vize_emit_bound_{usage_idx} = {box_name}emit_props extends [] ? number extends {parameters}[\"length\"] ? false : 0 extends {parameters}[\"length\"] ? false : __vize_emit_ctor_{usage_idx} extends new () => any ? true : false : false; type __vize_emit_capture_{usage_idx} = {selector}<__vize_emit_bound_{usage_idx} extends true ? {parameters}[0] : never>;\n",
    );
}

/// The call's input: the usual one, or one that returns the literal's type.
fn input_type(library: &str, component: &str, (usage_idx, hoisted): (usize, bool)) -> String {
    let input = crate::virtual_ts::helpers::shared_types::EMIT_GATE_INPUT.select(hoisted);
    cstr!(
        "(__vize_emit_bound_{usage_idx} extends true ? __vize_emit_capture_{usage_idx} : {input}<{library}, typeof {component}, typeof __vize_emit_factory_{usage_idx}>)"
    )
}

/// The gated call, with its input captured when `bound`.
pub(super) fn append_gated_call(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    (indent, library, component, emit_props): (&str, &str, &str, &str),
    (usage_idx, hoisted): (usize, bool),
) {
    if !bound {
        super::super::emit_props_gate::append_gated_call(
            ts,
            indent,
            library,
            component,
            emit_props,
            (usage_idx, hoisted),
        );
        return;
    }
    append_gate(ts, indent, (library, component), (usage_idx, hoisted));
    let resolver = crate::virtual_ts::helpers::shared_types::EMIT_GATE_RESOLVER.select(hoisted);
    let input = input_type(library, component, (usage_idx, hoisted));
    append!(
        *ts,
        "{indent}const __vize_emit_factory_{usage_idx} = (undefined as unknown as {resolver}<{library}, typeof {component}>)({component}); const {emit_props} = (undefined as unknown as {input})(",
    );
}

/// The guarded gated call, with its input captured when `bound`.
pub(super) fn append_guarded_input(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    (indent, guard, library, component): (&str, &str, &str, &str),
    (usage_idx, hoisted): (usize, bool),
) {
    if !bound {
        super::super::emit_props_gate::append_guarded_input(
            ts,
            indent,
            guard,
            library,
            component,
            (usage_idx, hoisted),
        );
        return;
    }
    let input = input_type(library, component, (usage_idx, hoisted));
    append!(
        *ts,
        "{indent}if ({guard}) return (undefined as unknown as {input})(",
    );
}

/// Constructs the component with the captured props, outside the usage's
/// guard: the value is inference-only.
pub(super) fn append_instance(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &super::EmitInferenceContext<'_, '_>,
    (usage_idx, gated, guarded): (usize, bool, bool),
) {
    let (indent, component) = (ctx.indent, ctx.component_ref);
    if !gated {
        // A direct call captures nothing.
        append!(
            *ts,
            "{indent}type __vize_emit_bound_{usage_idx} = false;\n{indent}const __vize_emit_instance_{usage_idx} = undefined as any;\n",
        );
        return;
    }
    if guarded {
        let hoisted = ctx.hoist_shared_preamble;
        append_gate(ts, indent, (ctx.library, component), (usage_idx, hoisted));
    }
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.\n{indent}const __vize_emit_instance_{usage_idx} = new (undefined as unknown as (__vize_emit_bound_{usage_idx} extends true ? typeof {component} : any))(__vize_emit_props_{usage_idx});\n",
    );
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
    use crate::virtual_ts::helpers::shared_types::{EMIT_PROPS, LISTENER_ARGS};
    let (indent, hoisted) = (ctx.indent, ctx.hoist_shared_preamble);
    let emit_props = EMIT_PROPS.select(hoisted);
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
