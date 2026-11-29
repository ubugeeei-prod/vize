//! Bound-props instances of unmarked constructors.
//!
//! An unmarked constructor (a packaged `DefineComponent`, a hand-typed
//! constructor intersection) reaches `$EmitPropsFactory` through inference
//! from its last construct signature, whose type parameters TypeScript erases
//! to their constraints: `new <T>(props: Props<T>)` reads `Props<unknown>`, and
//! so do its `$props` listeners. vue-tsc constructs the component with the
//! bound props instead (`new Comp(props)`), which resolves the overloads and
//! infers `T` from them.
//!
//! The gated call of such a component captures the type of its props literal,
//! and a `new` expression constructs the component with that type. A listener
//! prop of the instance's `$props` then types the payload, ahead of the
//! factory's own inference, as vue-tsc reads props before emits. Every other
//! route leaves no capture, so its instance is `{}` and the payload is the
//! factory's, as before. A component imported from an SFC is always marked and
//! never takes the capture, so its usages emit none of this.

use vize_carton::{String, append, cstr};
use vize_croquis::{Croquis, ScopeData, analysis::ComponentUsage};

/// Whether a usage's emit-props call constructs a bound instance: a static
/// target with valued props and no spread, under the emit gate, whose binding
/// is not an SFC import. Every listener of the usage reads the same answer.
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

/// `component_ref`'s root binding is a value import from a `.vue` module.
fn imports_sfc(summary: &Croquis, component_ref: &str) -> bool {
    let is_ident = |c: char| c == '_' || c == '$' || c.is_alphanumeric();
    let root = component_ref
        .split(|c: char| !is_ident(c))
        .next()
        .unwrap_or_default();
    summary.scopes.iter().any(|scope| {
        matches!(
            scope.data(),
            ScopeData::ExternalModule(module)
                if !module.is_type_only
                    && module.source.ends_with(".vue")
                    && module.exports.iter().any(|export| export.local_name == root)
        )
    })
}

/// Closed factories capture the props literal with their existing contextual
/// input. Generic factories keep TypeScript's higher-order inference through
/// the captured value below. A transformed last overload cannot replace an
/// overloaded factory: it must still satisfy every original call signature.
fn capture(library: &str, component_ref: &str, input: &str, usage_idx: usize) -> String {
    cstr!(
        "({input} extends infer __F ? [{library}] extends [true] ? __F : 0 extends (1 & typeof {component_ref}) ? __F : typeof {component_ref} extends {{ readonly __vizeComponentMarker: true }} ? __F : typeof {component_ref} extends abstract new (...args: any) => any ? [__F] extends [(props: infer __P) => infer __R] ? (<__G>() => __G extends __F ? 1 : 2) extends <__G>() => __G extends (props: __P) => __R ? 1 : 2 ? <__A extends __P>(props: __A) => __R & {{ readonly __vizeBoundProps: [__A] }} : typeof __vize_emit_factory_{usage_idx}.captured extends __F ? typeof __vize_emit_factory_{usage_idx}.captured : __F : __F : __F : never)"
    )
}

/// A value-level higher-order call propagates the factory's type parameters
/// and contextual callbacks; conditional `infer` alone erases them. Keep both
/// functions in the existing factory binding, introducing no lexical name that
/// could capture an authored prop or guard expression. The duplicate resolver
/// call contains no authored props; this virtual code is never executed.
fn factory(library: &str, component_ref: &str, hoisted: bool) -> String {
    let resolver = crate::virtual_ts::helpers::shared_types::EMIT_GATE_RESOLVER.select(hoisted);
    let resolve = cstr!(
        "(undefined as unknown as {resolver}<{library}, typeof {component_ref}>)({component_ref})"
    );
    cstr!(
        "{{ original: {resolve}, captured: (undefined as unknown as <__P, __R>(factory: (props: __P) => __R) => (props: __P) => __R & {{ readonly __vizeBoundProps: [__P] }})({resolve}) }}"
    )
}

fn input_type(library: &str, component_ref: &str, usage_idx: usize, hoisted: bool) -> String {
    let input = crate::virtual_ts::helpers::shared_types::EMIT_GATE_INPUT.select(hoisted);
    capture(
        library,
        component_ref,
        &cstr!(
            "{input}<{library}, typeof {component_ref}, typeof __vize_emit_factory_{usage_idx}.original>"
        ),
        usage_idx,
    )
}

/// The gated call, with its input captured when `bound`.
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
    let factory = factory(library, component_ref, hoisted);
    let input = input_type(library, component_ref, usage_idx, hoisted);
    append!(
        *ts,
        "{indent}const __vize_emit_factory_{usage_idx} = {factory}; const {emit_props} = (undefined as unknown as {input})(",
    );
}

/// Keep the paired factory outside a guarded inference arrow, under the same
/// inference-only ignore as the original factory call.
pub(super) fn append_guarded_factory(
    bound: bool,
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    library: &str,
    component_ref: &str,
    (usage_idx, hoisted): (usize, bool),
) {
    if !bound {
        super::super::emit_props_gate::append_guarded_factory(
            ts,
            indent,
            library,
            component_ref,
            (usage_idx, hoisted),
        );
        return;
    }
    let factory = factory(library, component_ref, hoisted);
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only factory; called before the guard below.\n{indent}const __vize_emit_factory_{usage_idx} = {factory};\n",
    );
}

/// The guarded gated call, with its input captured when `bound`.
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
    let input = input_type(library, component_ref, usage_idx, hoisted);
    append!(
        *ts,
        "{indent}if ({guard}) return (undefined as unknown as {input})(",
    );
}

/// Constructs the component with the captured props type. A direct call
/// captures nothing, so its instance is `{}`; the instance exists wherever the
/// emit-props call does, for every later listener of the usage.
pub(super) fn append_instance(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    component_ref: &str,
    usage_idx: usize,
) {
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.\n{indent}const __vize_emit_instance_{usage_idx} = new (undefined as unknown as (typeof __vize_emit_props_{usage_idx} extends {{ readonly __vizeBoundProps: [unknown] }} ? typeof {component_ref} : new (props: unknown) => {{}}))(undefined as unknown as (typeof __vize_emit_props_{usage_idx} extends {{ readonly __vizeBoundProps: [infer __A] }} ? __A : never));\n",
    );
}

/// Opens and closes the inferred-arguments alias around the factory's own
/// inference. Known bound-instance listener props win, then its instantiated
/// `$emit`, before the factory whose generic return may have been erased.
pub(super) fn args_frame(
    bound: bool,
    usage_idx: usize,
    ctx: &super::EmitInferenceContext<'_, '_>,
) -> (String, &'static str) {
    if !bound {
        return (String::default(), "");
    }
    let prop_key = ctx.prop_key;
    let raw_key = ctx.raw_prop_key;
    let hoisted = ctx.hoist_shared_preamble;
    let props = cstr!(
        "(typeof __vize_emit_instance_{usage_idx} extends {{ $props: infer __P }} ? __P : {{}})"
    );
    let args = super::super::listener_contract::listener_args(&props, prop_key, raw_key);
    let emit_props = crate::virtual_ts::helpers::shared_types::EMIT_PROPS.select(hoisted);
    let emits = cstr!(
        "{emit_props}<typeof __vize_emit_instance_{usage_idx} extends {{ $emit: infer __E }} ? __E : never>"
    );
    let emit_args = super::super::listener_contract::listener_args(&emits, prop_key, raw_key);
    (
        cstr!(
            "({args}) extends infer __B extends unknown[] ? unknown[] extends __B ? ({emit_args}) extends infer __EArgs extends unknown[] ? unknown[] extends __EArgs ? ("
        ),
        ") : __EArgs : never : __B : never",
    )
}
