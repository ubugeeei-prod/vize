//! Props of constructors whose type parameters are instantiated per use.
//!
//! The whole-props check of such a usage reads the bound instance as well
//! ([`append_checker`]); the rest of this module types its inline callbacks.
//!
//! A usage with an inline callback prop already resolves its child's props from
//! a copy of its literal, and selects a union branch from a second copy whose
//! callbacks are erased. A constructor has no resolver, so its callback was
//! checked against the last construct signature with its type parameters
//! erased, `format: (value: unknown) => unknown`. vue-tsc types the callback
//! from the instance that the bound props construct.
//!
//! The gate is `true` for an unmarked constructor that declares a props
//! parameter. Only there does the erased copy take its contextual type from
//! that parameter, and a `new` expression construct the component with it; the
//! callbacks are `any` and infer nothing. The instance's `$props` then replace
//! the empty resolution. A packaged `DefineComponent` takes `any[]`, so every
//! other component keeps its types, through aliases instantiated once per
//! component.

use vize_carton::{String, append, cstr};
use vize_semantic::{ScopeChain, ScopeData, croquis::ComponentUsage};

/// `component_ref`'s root binding is a value import from a `.vue` module.
fn imports_sfc(scopes: &ScopeChain, component_ref: &str) -> bool {
    let is_ident = |c: char| c == '_' || c == '$' || c.is_alphanumeric();
    scopes.iter().any(|scope| {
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

/// Whether a usage writes the gate: it has a prop to infer from besides its
/// inline callbacks, and its component is not an SFC import.
pub(super) fn applies(usage: &ComponentUsage, component_ref: &str, scopes: &ScopeChain) -> bool {
    (!usage.spread_props.is_empty()
        || usage.props.iter().any(|prop| {
            super::component_props::is_checkable_prop(prop)
                && !crate::virtual_ts::scope::is_inline_callback_prop(prop)
        }))
        && !imports_sfc(scopes, component_ref)
}

/// The names of one usage's gate and instance.
fn names(idx: usize) -> (String, String) {
    (
        cstr!("__vize_props_bound_{idx}"),
        cstr!("__vize_props_instance_{idx}"),
    )
}

/// The gate: an unmarked constructor with one or two required parameters. A
/// marked SFC reads `any`, whose parameters are not a tuple, and a component
/// without construct signatures `never`; the latter's constraint error is on
/// the ignored line.
pub(super) fn append_gate(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    component: &str,
    idx: usize,
) {
    write_gate(ts, indent, component, names(idx).0.as_str());
}

fn write_gate(ts: &mut crate::virtual_ts::TextBuf, indent: &str, component: &str, gate: &str) {
    // Qualified, so that an authored type of the same name cannot shadow it.
    let parameters = cstr!("globalThis.ConstructorParameters<{gate}_ctor>");
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only gate.\n{indent}type {gate}_ctor = typeof {component} extends {{ readonly __vizeComponentMarker: true }} ? any : typeof {component}; type {gate}_length = {parameters}[\"length\"]; type {gate} = number extends {gate}_length ? false : 0 extends {gate}_length ? false : 1 extends {gate}_length ? true : 2 extends {gate}_length ? true : false; type {gate}_input = {gate} extends true ? {parameters}[0] : never;\n",
    );
}

/// The type the erased copy is selected against.
pub(super) fn selector_input(resolved: &str, idx: usize) -> String {
    let (gate, _) = names(idx);
    cstr!("{gate} extends true ? {gate}_input : typeof {resolved}")
}

/// Constructs the component with the erased copy, and returns the type that
/// replaces the resolution.
pub(super) fn append_instance(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    component: &str,
    (resolved, selected): (&str, &str),
    idx: usize,
) -> String {
    let (gate, instance) = names(idx);
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only bound instance; the canonical component-props call owns diagnostics.\n{indent}const {instance} = new (undefined as unknown as ({gate} extends true ? typeof {component} : any))(undefined as unknown as typeof {selected});\n{indent}// @ts-ignore An instance may lack the member.\n{indent}type {gate}_props = {gate} extends true ? 0 extends (1 & (typeof {instance})[\"$props\"]) ? typeof {resolved} : (typeof {instance})[\"$props\"] : typeof {resolved};\n",
    );
    cstr!("{gate}_props")
}

/// The whole-props check of a usage, typed from the instance that its authored
/// props construct, as vue-tsc's `new Component({ ... })`.
///
/// The usage's checker reads the last construct signature with its type
/// parameters erased, so `<Pair value="text" :other="1" />` checked
/// `other: unknown` and a missing prop was reported against `unknown`. Where
/// the gate holds, the instance that an inert copy of the literal constructs
/// supplies the `$props` instead. An unmarked constructor has no emit or
/// fallthrough marker, so its listeners add nothing either way. Every other
/// component, and an instance without typed `$props`, keeps `checker`.
///
/// The alias extends the usage checker's name, so the call still reads as the
/// usage's whole-props check to consumers that place probes before it.
pub(super) fn append_checker(
    ts: &mut crate::virtual_ts::TextBuf,
    indent: &str,
    (component, checker, idx): (&str, &str, usize),
    hoisted: bool,
    literal: impl FnOnce(&mut crate::virtual_ts::TextBuf),
) -> String {
    let gate = cstr!("__vize_check_bound_{idx}");
    write_gate(ts, indent, component, gate.as_str());
    append!(
        *ts,
        "{indent}// @ts-ignore Inference-only bound instance; the mapped whole-props call owns diagnostics.\n{indent}const {gate}_instance = new (undefined as unknown as ({gate} extends true ? typeof {component} : any))("
    );
    literal(ts);
    let prop_checker = crate::virtual_ts::helpers::shared_types::PROP_CHECKER.select(hoisted);
    let emit_listeners = crate::virtual_ts::helpers::shared_types::EMIT_LISTENERS.select(hoisted);
    append!(
        *ts,
        ");\n{indent}// @ts-ignore An instance may lack the member.\n{indent}type {checker}_bound = {gate} extends true ? 0 extends (1 & (typeof {gate}_instance)[\"$props\"]) ? {checker} : {prop_checker}<typeof {component}, (typeof {gate}_instance)[\"$props\"] & {emit_listeners}<typeof {component}>, $ComponentCheckTail<typeof {component}>> : {checker};\n",
    );
    cstr!("{checker}_bound")
}
