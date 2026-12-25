use vize_carton::{FxHashSet, String, append, cstr};
use vize_semantic::croquis::{ComponentUsage, PassedProp};

use super::component_ref_props::{component_ref_callback_type, is_inline_ref_callback_prop};
use super::inline_callback_classifier::is_direct_inline_function_prop_value;
use crate::virtual_ts::helpers::{
    component_aria_prop_keys, shared_types, to_camel_case, to_safe_identifier_fragment,
};

mod check_helpers;
pub(super) use check_helpers::append_prop_check_helpers;

/// Whether this prop's authored value is an inline function, which is the only
/// shape that needs the `$CallableProp` fallback.
///
/// The name filters mirror [`append_per_prop_aliases`] exactly, because the two
/// must agree: emitting the helper for a prop the alias loop then skips leaves
/// it unreferenced, which is `TS6196` on a clean SFC.
pub(crate) fn is_inline_callback_prop(prop: &PassedProp) -> bool {
    if prop.name_is_dynamic || prop.name.as_str() == "key" || prop.name.as_str() == "ref" {
        return false;
    }
    prop.is_dynamic
        && prop
            .value
            .as_ref()
            .is_some_and(|value| is_direct_inline_function_prop_value(value.as_str()))
}

/// Whether the value contains an inline callback whose standalone generation
/// would lose contextual typing. Legacy Vue 2 globals use this broader shape
/// to avoid reporting `TS7006` for values such as `[(value) => !!value]`.
pub(crate) fn contains_inline_function_prop_value(value: &str) -> bool {
    let value = value.trim();
    value.contains("=>") || value.starts_with("function") || value.starts_with("async function")
}

pub(super) fn has_inference_props(usage: &ComponentUsage) -> bool {
    usage.props.iter().any(|prop| {
        !prop.name_is_dynamic && prop.name.as_str() != "key" && prop.name.as_str() != "ref"
    })
}

/// The target the usage's whole props object literal is checked against. A
/// literal that omits a required prop is rejected as a whole (`TS2345` on the
/// element); a literal that passes a wrong value is elaborated to one `TS2322`
/// on that prop, matching vue-tsc's one-error behavior for #3569.
///
/// The elaborated `TS2322` lands on the literal's key, which maps back to the
/// authored attribute name — the same position, code and message the per-prop
/// check produces for that prop, so `dedup_diagnostics` collapses the pair. That
/// is why no widening is needed to keep a wrong prop from being reported twice.
///
/// Checking against the raw type is also the cheapest thing that can be
/// generated, which is a correctness property of its own here. An earlier
/// attempt at #3569 inferred the authored object as a generic `A` and picked
/// between a complete and a relaxed target by testing `A` against a projection
/// of the child's declared prop keys. On real projects that machinery both blew
/// past TypeScript's union-complexity limit (`TS2590`) and widened authored
/// string literals through the `A extends Record<string, unknown>` constraint,
/// turning `align="start"` into `string` and reporting correct code as wrong.
/// A checker that only works on toy inputs is worse than the bug it fixes, so
/// the whole-props target carries no conditional types, no mapped types and no
/// inference variable.
///
/// Consequences, covered by component-props and project tests: generated
/// children accept only public attrs unless a recorded fallthrough target opens
/// the attr tail, opaque children keep the permissive tail, Vue public/listener
/// props do not satisfy required own props, inline callback contextual typing
/// stays intact, and the `exactOptionalPropertyTypes` absent-vs-`undefined`
/// distinction survives.
///
/// Vize's public `$props` accepts camel- and kebab-case aliases, which requires
/// camel-case keys to be optional there. The generated props literal already
/// camelizes every authored static name, so the internal `__vizeRawProps`
/// marker preserves the declaration's requiredness for this whole-object
/// check without constructing every camel/kebab key combination. External
/// components have no marker and continue to use their public `$props`.
///
/// Only the **non-generic** branch of `$PropChecker` uses this type; a
/// generic child resolves through its own `__vizeCheck` signature and ignores
/// it, so the generic inference path is untouched.
///
/// Note the code divergence. TypeScript 6, which `vue-tsc` pins, reports the
/// exact-optional rejection as `TS2379`; the native TypeScript 7 runtime
/// vize runs reports the identical code against the identical target as `TS2345`
/// with the same explanation nested one level down. Confirmed by running both
/// compilers over the same file across five target shapes, including
/// `vue-tsc`'s own. It is a compiler-version difference, not something the
/// generated code can steer.
pub(super) fn append_prop_checker_alias(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    component_type_name: &str,
    component_ref: &str,
    idx: usize,
    (relax_required, hoist_shared_preamble, loose_legacy_attrs): (bool, bool, bool),
    sharing: (Option<usize>, bool, bool),
) {
    let (shared_idx, force_value_props, needs_component_alias) = sharing;
    if let Some(shared_idx) = shared_idx {
        // The shared checker already owns its props and tail. Only model
        // writeback and typed spread checks read a per-usage component alias.
        if needs_component_alias {
            vize_shared_lib::emit_ts!(
                ts,
                "  type __{component_type_name}_Component_{idx} = __{component_type_name}_Component_{shared_idx};\n",
            );
        }
        // Per-prop aliases either reuse the canonical prop alias or read its
        // value-props contract directly. Intermediate aliases would be unused
        // whenever every prop was already shared (TS6196 under noUnusedLocals).
        vize_shared_lib::emit_ts!(
            ts,
            "  type __{component_type_name}_Check_{idx} = __{component_type_name}_Check_{shared_idx};\n",
        );
        return;
    }
    vize_shared_lib::emit_ts!(
        ts,
        "  type __{component_type_name}_Component_{idx} = typeof {component_ref};\n",
    );
    // The listener props synthesized from the child's `emits` join the check
    // target (#3890): they are part of Vue's public props contract, `vue-tsc`
    // lists them in the displayed parameter type, and their presence is what
    // types an authored `:on-save` binding instead of absorbing it as
    // `unknown`. A component without the marker contributes `{}`. So do the
    // child's required fallthrough props, which exist only for a child
    // generated under `checkRequiredFallthroughAttributes`.
    //
    // A usage that is itself this component's fallthrough root under that
    // option forwards the child's required props to the parent, so it checks
    // the values it binds without demanding the ones it forwards.
    //
    // `$RequiredKeys` scans every fallthrough key, hundreds for a native root.
    // A surface whose every member admits `{}` has no required key, so pass
    // `never` and skip the scan; either branch is the same instantiation the
    // default arguments produce.
    let own_props = if relax_required {
        cstr!(
            "{}<__{component_type_name}_Props_{idx}>",
            crate::virtual_ts::generated_names::lib("Partial")
        )
    } else {
        cstr!("__{component_type_name}_Props_{idx}")
    };
    let record = crate::virtual_ts::generated_names::lib("Record");
    // Keep the standalone/content-mapper path on the original static format
    // strings. Passing the same local helper names through format arguments
    // leaves the output byte-identical but makes `fmt::write` reserve a few
    // extra bytes per component. The component-scope allocation gate measures
    // those requested bytes, so this deliberately duplicated branch is the
    // allocation-free fast path.
    if !hoist_shared_preamble {
        vize_shared_lib::emit_ts!(
            ts,
            "  type __{component_type_name}_CheckProps_{idx} = {own_props} & $EmitListeners<__{component_type_name}_Component_{idx}> & ($FallthroughProps<__{component_type_name}_Component_{idx}> extends infer __F ? [__F extends unknown ? {{}} extends __F ? never : __F : never] extends [never] ? $RequiredFallthroughProps<__{component_type_name}_Component_{idx}, __F, never> : $RequiredFallthroughProps<__{component_type_name}_Component_{idx}, __F> : never);\n",
        );
        if loose_legacy_attrs {
            vize_shared_lib::emit_ts!(
                ts,
                "  type __{component_type_name}_CheckTail_{idx} = {{ [__K in string]: unknown }};\n"
            );
        } else {
            vize_shared_lib::emit_ts!(
                ts,
                "  type __{component_type_name}_CheckTail_{idx} = $ComponentCheckTail<__{component_type_name}_Component_{idx}>;\n",
            );
        }
        if force_value_props || usage_needs_per_prop_aliases(usage) {
            if record == "Record" {
                vize_shared_lib::emit_ts!(
                    ts,
                    "  type __{component_type_name}_ValueProps_{idx} = $IsLibraryGenericExport<__{component_type_name}_Component_{idx}> extends true ? Record<string, any> : __{component_type_name}_Props_{idx} & $EmitListeners<__{component_type_name}_Component_{idx}> & $PublicComponentAttrs;\n",
                );
            } else {
                vize_shared_lib::emit_ts!(
                    ts,
                    "  type __{component_type_name}_ValueProps_{idx} = $IsLibraryGenericExport<__{component_type_name}_Component_{idx}> extends true ? {record}<string, any> : __{component_type_name}_Props_{idx} & $EmitListeners<__{component_type_name}_Component_{idx}> & $PublicComponentAttrs;\n",
                );
            }
        }
        vize_shared_lib::emit_ts!(
            ts,
            "  type __{component_type_name}_Check_{idx} = $PropChecker<__{component_type_name}_Component_{idx}, __{component_type_name}_CheckProps_{idx}, __{component_type_name}_CheckTail_{idx}>;\n",
        );
        return;
    }
    let emit_listeners = shared_types::EMIT_LISTENERS.select(hoist_shared_preamble);
    // That required-fallthrough selection depends only on the component type:
    // the shared helper is evaluated once per component type, not per usage.
    let required_fallthrough = shared_types::USAGE_REQUIRED_FALLTHROUGH.select(true);
    let is_library_generic = shared_types::IS_LIBRARY_GENERIC_EXPORT.select(hoist_shared_preamble);
    let prop_checker = shared_types::PROP_CHECKER.select(hoist_shared_preamble);
    vize_shared_lib::emit_ts!(
        ts,
        "  type __{component_type_name}_CheckProps_{idx} = {own_props} & {emit_listeners}<__{component_type_name}_Component_{idx}> & {required_fallthrough}<__{component_type_name}_Component_{idx}>;\n",
    );
    if loose_legacy_attrs {
        vize_shared_lib::emit_ts!(
            ts,
            "  type __{component_type_name}_CheckTail_{idx} = {{ [__K in string]: unknown }};\n"
        );
    } else {
        vize_shared_lib::emit_ts!(
            ts,
            "  type __{component_type_name}_CheckTail_{idx} = $ComponentCheckTail<__{component_type_name}_Component_{idx}>;\n",
        );
    }
    if force_value_props || usage_needs_per_prop_aliases(usage) {
        if record == "Record" {
            vize_shared_lib::emit_ts!(
                ts,
                "  type __{component_type_name}_ValueProps_{idx} = {is_library_generic}<__{component_type_name}_Component_{idx}> extends true ? Record<string, any> : __{component_type_name}_Props_{idx} & {emit_listeners}<__{component_type_name}_Component_{idx}> & $PublicComponentAttrs;\n",
            );
        } else {
            vize_shared_lib::emit_ts!(
                ts,
                "  type __{component_type_name}_ValueProps_{idx} = {is_library_generic}<__{component_type_name}_Component_{idx}> extends true ? {record}<string, any> : __{component_type_name}_Props_{idx} & {emit_listeners}<__{component_type_name}_Component_{idx}> & $PublicComponentAttrs;\n",
            );
        }
    }
    vize_shared_lib::emit_ts!(
        ts,
        "  type __{component_type_name}_Check_{idx} = {prop_checker}<__{component_type_name}_Component_{idx}, __{component_type_name}_CheckProps_{idx}, __{component_type_name}_CheckTail_{idx}>;\n",
    );
}

pub(super) fn usage_needs_per_prop_aliases(usage: &ComponentUsage) -> bool {
    usage.props.iter().any(|prop| {
        (!prop.name_is_dynamic && prop.name.as_str() != "key" && prop.value.is_some())
            && (prop.name.as_str() != "ref" || is_inline_ref_callback_prop(prop))
    })
}

///
/// An inline callback prop gets the `$CallableProp` fallback for a child
/// without `__vizeResolveProps`. Vize generic children replace it at the value
/// check with their instantiated resolver result. Every other prop keeps the
/// statically extracted type.
///
/// The fallthrough fallback is `$PropValueOr<P, 'key', C>`: TypeScript resolves
/// `$FallthroughValue<C, 'key'>` only when P declares no such key, and caches
/// it per component and key.
pub(super) fn prop_alias_type(
    prop: &PassedProp,
    component_type_name: &str,
    idx: usize,
    camel_prop_name: &str,
    fallthrough_prop_name: &str,
    hoist_shared_preamble: bool,
) -> String {
    if !hoist_shared_preamble {
        if prop.name.as_str() == "ref" && is_inline_ref_callback_prop(prop) {
            return component_ref_callback_type(component_type_name, idx, false);
        }
        let normalized = prop_value_or(
            "$PropValueOr",
            component_type_name,
            idx,
            camel_prop_name,
            fallthrough_prop_name,
        );
        let raw_aria_prop_name =
            component_aria_prop_keys(fallthrough_prop_name).map(|(raw, _)| raw);
        let resolved = if let Some(raw_prop_name) = raw_aria_prop_name {
            cstr!(
                "$PropValue<__{component_type_name}_Props_{idx}, '{raw_prop_name}', {normalized}>"
            )
        } else if fallthrough_prop_name == camel_prop_name {
            normalized
        } else {
            cstr!(
                "$PropValue<__{component_type_name}_ValueProps_{idx}, '{fallthrough_prop_name}', {normalized}>"
            )
        };
        return if is_inline_callback_prop(prop) {
            cstr!("$CallableProp<{resolved}>")
        } else {
            resolved
        };
    }
    let prop_value = shared_types::PROP_VALUE.select(hoist_shared_preamble);
    let callable_prop = shared_types::CALLABLE_PROP.select(hoist_shared_preamble);
    let prop_value_or_ref = shared_types::PROP_VALUE_OR.select(hoist_shared_preamble);
    if prop.name.as_str() == "ref" && is_inline_ref_callback_prop(prop) {
        return component_ref_callback_type(component_type_name, idx, true);
    }
    let normalized = prop_value_or(
        prop_value_or_ref,
        component_type_name,
        idx,
        camel_prop_name,
        fallthrough_prop_name,
    );
    // A declared raw ARIA key is authoritative even when Vue authored the
    // camel alias. Resolve it before the whole-object presence witness removes
    // `undefined`; otherwise a required `'aria-label': string` can degrade to
    // the permissive HTML fallthrough for `ariaLabel`.
    let raw_aria_prop_name = component_aria_prop_keys(fallthrough_prop_name).map(|(raw, _)| raw);
    // A declared literal key such as `data-owned` is still an owned prop.
    // Try its authored spelling before the normal camelized alias and root.
    let resolved = if let Some(raw_prop_name) = raw_aria_prop_name {
        cstr!("{prop_value}<__{component_type_name}_Props_{idx}, '{raw_prop_name}', {normalized}>")
    } else if fallthrough_prop_name == camel_prop_name {
        normalized
    } else {
        cstr!(
            "{prop_value}<__{component_type_name}_ValueProps_{idx}, '{fallthrough_prop_name}', {normalized}>"
        )
    };
    if is_inline_callback_prop(prop) {
        cstr!("{callable_prop}<{resolved}>")
    } else {
        resolved
    }
}

fn prop_value_or(
    helper: &str,
    component_type_name: &str,
    idx: usize,
    camel_prop_name: &str,
    fallthrough_prop_name: &str,
) -> String {
    let props = cstr!("__{component_type_name}_ValueProps_{idx}");
    let component = cstr!("__{component_type_name}_Component_{idx}");
    if fallthrough_prop_name == camel_prop_name {
        cstr!("{helper}<{props}, '{camel_prop_name}', {component}>")
    } else {
        cstr!("{helper}<{props}, '{camel_prop_name}', {component}, '{fallthrough_prop_name}'>")
    }
}

/// One `__X_N_prop_<name>` alias per distinct prop name the usage binds.
///
/// A repeated attribute — a static `class` next to a bound `:class` — reuses the
/// same child prop type, and emitting the alias twice would be a `TS2300` in the
/// generated module, so the name set is deduplicated. A later use of the same
/// contract points at the canonical usage's alias when the prop shape matches,
/// so the `$PropValue` type is emitted once.
pub(super) fn append_per_prop_aliases(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    component_type_name: &str,
    idx: usize,
    (hoist_shared_preamble, shared): (bool, Option<(usize, &ComponentUsage)>),
    may_be_union: bool,
) {
    let mut declared_aliases = FxHashSet::default();
    for prop in &usage.props {
        if !emits_prop_alias(prop) {
            continue;
        }
        let safe_prop_name = to_safe_identifier_fragment(prop.name.as_str());
        if !declared_aliases.insert(safe_prop_name.clone()) {
            continue;
        }
        if let Some((shared_idx, canonical)) = shared
            && let Some(canonical_prop) =
                first_emitted_prop_alias(canonical, safe_prop_name.as_str())
        {
            if same_prop_alias_shape(canonical_prop, prop) {
                vize_shared_lib::emit_ts!(
                    ts,
                    "  type __{component_type_name}_{idx}_prop_{safe_prop_name} = __{component_type_name}_{shared_idx}_prop_{safe_prop_name};\n",
                );
                continue;
            }
            if canonical_prop.name == prop.name
                && !is_inline_callback_prop(canonical_prop)
                && is_inline_callback_prop(prop)
                && !is_inline_ref_callback_prop(prop)
            {
                let callable = shared_types::CALLABLE_PROP.select(hoist_shared_preamble);
                vize_shared_lib::emit_ts!(
                    ts,
                    "  type __{component_type_name}_{idx}_prop_{safe_prop_name} = {callable}<__{component_type_name}_{shared_idx}_prop_{safe_prop_name}>;\n",
                );
                continue;
            }
        }
        let camel_prop_name = to_camel_case(prop.name.as_str());
        let contract_idx = shared.map_or(idx, |(shared_idx, _)| shared_idx);
        let mut alias = prop_alias_type(
            prop,
            component_type_name,
            contract_idx,
            &camel_prop_name,
            prop.name.as_str(),
            hoist_shared_preamble,
        );
        if may_be_union && prop.name.as_str() != "ref" && !is_inline_callback_prop(prop) {
            alias = super::component_props::union_props::accept_undeclared(
                alias.as_str(),
                cstr!("__{component_type_name}_ValueProps_{contract_idx}").as_str(),
                &camel_prop_name,
                prop.name.as_str(),
            );
        }
        append!(
            *ts,
            "  type __{component_type_name}_{idx}_prop_{safe_prop_name} = {alias};\n",
        );
    }
}

fn emits_prop_alias(prop: &PassedProp) -> bool {
    !prop.name_is_dynamic
        && prop.name.as_str() != "key"
        && prop.value.is_some()
        && (prop.name.as_str() != "ref" || is_inline_ref_callback_prop(prop))
}

fn first_emitted_prop_alias<'a>(
    usage: &'a ComponentUsage,
    safe_name: &str,
) -> Option<&'a PassedProp> {
    let mut declared = FxHashSet::default();
    for prop in &usage.props {
        if !emits_prop_alias(prop) {
            continue;
        }
        let safe = to_safe_identifier_fragment(prop.name.as_str());
        if !declared.insert(safe.clone()) {
            continue;
        }
        if safe.as_str() == safe_name {
            return Some(prop);
        }
    }
    None
}

/// Same authored key and the same callback wrapper. A static value and an
/// inline callback stay distinct so each check keeps its diagnostic code.
fn same_prop_alias_shape(canonical: &PassedProp, prop: &PassedProp) -> bool {
    canonical.name.as_str() == prop.name.as_str()
        && is_inline_callback_prop(canonical) == is_inline_callback_prop(prop)
        && is_inline_ref_callback_prop(canonical) == is_inline_ref_callback_prop(prop)
}
