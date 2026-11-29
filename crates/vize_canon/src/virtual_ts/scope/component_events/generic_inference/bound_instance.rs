//! Bound instances of unmarked constructors.
//!
//! An unmarked constructor (a packaged `DefineComponent`, a hand-typed
//! constructor intersection) reaches `$EmitPropsFactory` through inference
//! from its construct signatures. Inference reads the last signature of an
//! overloaded type with its type parameters erased to their constraints, so
//! `new <T>(props: Props<T>)` answers `Props<unknown>`. vue-tsc constructs the
//! component with the authored props, `new Comp({ ... })`, which resolves the
//! overloads and infers `T` with the literal as its contextual argument.
//!
//! The factory call is emitted exactly as for any other component. A usage
//! whose component may be an unmarked constructor also constructs it with the
//! same literal, and the payload reads, in vue-tsc's order, the instance's
//! listener prop, its `$emit`, and then the factory. Marked SFCs, resolver
//! components, library functions and `any` construct an empty instance, whose
//! two answers are unknown, so they keep the factory's. A component imported
//! from an SFC is always marked and emits none of this.

use vize_carton::{String, append, cstr};
use vize_croquis::{Croquis, ScopeData, analysis::ComponentUsage};

/// Whether a usage constructs a bound instance: a static target with valued
/// single-line props and no spread, in a closed template, whose binding is not
/// an SFC import and is not narrowed by the usage's single-line guard. The
/// answer depends on the usage alone, so every listener of it reads the same.
pub(super) fn applies(
    ctx: &super::EmitInferenceContext<'_, '_>,
    usage: &ComponentUsage,
    full_guard: Option<&str>,
) -> bool {
    use super::super::emit_props_gate::{guard_reads, is_single_line};
    ctx.gated_inference
        && usage.spread_props.is_empty()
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

/// Constructs the component with the usage's props literal, inside the usage's
/// own guard. The listeners are spread as `any`, as vue-tsc passes them: a
/// required listener prop is present, and an undeclared attribute is not an
/// excess property that rejects an overload.
pub(super) fn append_instance(
    ts: &mut crate::virtual_ts::TextBuf,
    ctx: &super::EmitInferenceContext<'_, '_>,
    usage: &ComponentUsage,
    entries: &[super::InferenceEntry<'_>],
    (usage_idx, guard): (usize, Option<&str>),
) {
    let (indent, component) = (ctx.indent, ctx.component_ref);
    // A branch that tests `typeof component` itself would intersect it with the
    // tested constructor there, and that signature's `any` would win overload
    // resolution. The test is therefore a separate boolean.
    let constructor = cstr!(
        "new (undefined as unknown as ((0 extends (1 & typeof {component}) ? false : typeof {component} extends {{ readonly __vizeComponentMarker: true }} | {{ __vizeResolveEmitProps?: any }} | {{ __vizeResolveProps?: any }} ? false : typeof {component} extends new (...args: any) => any ? true : false) extends true ? typeof {component} : new (props: unknown) => {{}}))("
    );
    const IGNORE: &str = "// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.";
    match guard {
        Some(guard) => {
            let guard = crate::virtual_ts::expressions::isolate_incomplete_expression(guard);
            let guard = guard.as_str();
            append!(
                *ts,
                "{indent}const __vize_emit_instance_{usage_idx} = (void 0, () => {{\n{indent}  {IGNORE}\n{indent}  if ({guard}) return {constructor}{{\n",
            );
        }
        None => append!(
            *ts,
            "{indent}{IGNORE}\n{indent}const __vize_emit_instance_{usage_idx} = {constructor}{{\n",
        ),
    }
    append!(
        *ts,
        "{indent}  ...(undefined as unknown as {{ [__K in never"
    );
    for event in usage.events.iter().filter(|event| !event.name_is_dynamic) {
        let key = super::super::listener_contract::keys(event.name.as_str()).listener_key;
        append!(*ts, " | {key}");
    }
    ts.push_str("]: any }),\n");
    for entry in entries {
        append!(
            *ts,
            "{indent}  // @ts-ignore Inference-only prop; the canonical component-props call owns diagnostics.\n{indent}  \"{}\": {},\n",
            entry.name,
            entry.value(),
        );
    }
    append!(*ts, "{indent}}});\n");
    if guard.is_some() {
        append!(
            *ts,
            "{indent}  return undefined as never;\n{indent}}})();\n"
        );
    }
}

/// Opens and closes the inferred-arguments alias around the factory's own
/// inference: the bound instance's listener prop wins when it is known, then
/// its `$emit`.
pub(super) fn args_frame(
    bound: bool,
    usage_idx: usize,
    ctx: &super::EmitInferenceContext<'_, '_>,
) -> (String, &'static str) {
    if !bound {
        return (String::default(), "");
    }
    let emit_props =
        crate::virtual_ts::helpers::shared_types::EMIT_PROPS.select(ctx.hoist_shared_preamble);
    let args =
        super::super::listener_contract::listener_args("__P", ctx.prop_key, ctx.raw_prop_key);
    // Any, never or absent members answer `unknown[]` or `never`: unknown.
    (
        cstr!(
            "([typeof __vize_emit_instance_{usage_idx}] extends [{{ $props: infer __P }}] ? {args} : unknown[]) extends infer __B ? [unknown[] extends __B ? never : __B] extends [never] ? ([typeof __vize_emit_instance_{usage_idx}] extends [{{ $emit: infer __E }}] ? {emit_props}<__E> extends infer __P ? {args} : never : unknown[]) extends infer __B ? [unknown[] extends __B ? never : __B] extends [never] ? ("
        ),
        ") : __B : never : __B : never",
    )
}
