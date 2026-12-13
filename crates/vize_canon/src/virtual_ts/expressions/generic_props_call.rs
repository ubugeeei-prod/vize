//! The single call into a child's generic functional prop-checker, and the
//! slot-resolver call that instantiates the child's generics for its slots.
//!
//! Split out of [`super::component_props`] so that module stays inside the
//! per-file source-length budget. The props object literal both calls pass is
//! assembled by [`super::props_literal`].

use super::super::helpers::to_safe_identifier_fragment;
use super::super::scope::{append_chained_vif_guard_close, append_chained_vif_guard_open};
use super::super::types::VizeMapping;
use super::component_props::ComponentPropSource;
use super::constructor_instance;
use super::props_literal::{
    append_camelized_key_alias, append_inference_props_literal, append_props_literal,
};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::cstr;
use vize_croquis::croquis::ComponentUsage;

/// Emit a single call into the child's generic functional prop-checker (#775),
/// assembling the dynamic props into one object literal so TypeScript can infer
/// the child's generic parameter(s) across the boundary. For a non-generic /
/// built-in / library / `any` component the checker resolves to a
/// `(props: any) => void` no-op (see `$PropChecker` in scope.rs), so this
/// call reports nothing and the well-tested per-prop extraction above is the
/// sole check. Each property value is mapped back to its source attribute so a
/// `TS2322` from a wrongly-typed prop points at the offending binding.
///
/// Direct inline callbacks are the exception: their authored expression is
/// checked separately against the resolver's instantiated prop type. This call
/// receives `never` for that one entry so it keeps whole-object/required-prop
/// validation without also reporting a coarse property-key error.
///
/// A native constructor's usage checks the `$props` of the instance its props
/// construct instead (see [`super::bound_props::append_checker`]); a usage that
/// forwards its required props keeps the relaxed checker.
#[expect(
    clippy::too_many_arguments,
    reason = "generic prop checks share the component source context"
)]
pub(super) fn generate_generic_props_call(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    (usage, idx, component_ref): (&ComponentUsage, usize, &str),
    template_binding_access: &TemplateBindingAccess,
    source_context: ComponentPropSource<'_>,
    indent: &str,
    (typed_fallthrough_values, relaxed_required): (bool, bool),
    hoist_shared_preamble: bool,
) {
    let component_type_name = to_safe_identifier_fragment(usage.name.as_str());
    let expr_indent = if usage.vif_guard.is_some() {
        cstr!("{indent}  ")
    } else {
        indent.into()
    };

    if let Some(ref guard) = usage.vif_guard {
        append_chained_vif_guard_open(ts, indent, guard, "Inference-only guard");
    }

    // A root slot host's props already read its captured constructor result.
    let checker = if !relaxed_required
        && super::bound_props::applies(usage, component_ref, source_context.scopes)
        && constructor_instance::root_slot_scope(
            source_context.scopes,
            usage,
            hoist_shared_preamble,
        )
        .is_none()
    {
        super::bound_props::append_checker(
            ts,
            expr_indent.as_str(),
            (
                component_ref,
                cstr!("__{component_type_name}_Check_{idx}").as_str(),
                idx,
            ),
            hoist_shared_preamble,
            // The copy spans lines its `@ts-ignore` does not reach. Inert, its
            // diagnostics stay unmapped; the mapped call reports each value.
            |ts| {
                append_inference_props_literal(
                    ts,
                    usage,
                    template_binding_access,
                    source_context.inert(),
                    expr_indent.as_str(),
                );
            },
        )
    } else {
        cstr!("__{component_type_name}_Check_{idx}")
    };
    ts.push_str(expr_indent.as_str());
    if usage.slots.iter().any(|slot| {
        crate::virtual_ts::scope::slot_navigation_source_range(source_context.template, slot)
            .is_some()
    }) {
        let result = slot_navigation_result_name(source_context.scopes, idx);
        // `var` retains the inferred declaration type outside an authored
        // guard. Navigation reads only its type, including before this call;
        // the existing call and its diagnostic ownership stay in the guard.
        vize_l0::emit_ts!(ts, "var {result} = ");
    }
    vize_l0::emit_ts!(ts, "(undefined as unknown as {checker})(");
    let check_spread_values = typed_fallthrough_values && !usage.spread_props.is_empty();
    // TypeScript anchors an *argument* assignability failure — `TS2345` — at the
    // opening brace of the object literal. Mapping only that byte gives the
    // broad failure an authored owner without overlapping the per-property
    // rows nested inside the literal. Content Mapper forbids overlapping
    // virtual spans, so mapping the complete literal made its normalizer drop
    // this tag-name owner and the host fell through to the end of the tag.
    //
    // The per-entry mappings pushed below stay inside this range and remain the
    // anchor for a per-property failure; this one only catches what TypeScript
    // reports about the literal as a whole.
    let mut diagnostic_source = source_context;
    diagnostic_source.aria_value_contract_index = Some(idx);
    let literal_range = append_props_literal(
        ts,
        mappings,
        usage,
        template_binding_access,
        diagnostic_source,
        expr_indent.as_str(),
    );
    ts.push_str(");\n");
    append_camelized_key_alias(
        ts,
        usage,
        source_context.template,
        idx,
        expr_indent.as_str(),
    );
    let fallthrough_argument_range = check_spread_values.then(|| {
        vize_l0::emit_ts!(ts, "{expr_indent}const $FallthroughProps_{idx} = ");
        append_inference_props_literal(
            ts,
            usage,
            template_binding_access,
            source_context,
            expr_indent.as_str(),
        );
        ts.push_str(";\n");
        if hoist_shared_preamble {
            let fallthrough_spread_checker =
                crate::virtual_ts::helpers::shared_types::FALLTHROUGH_SPREAD_CHECKER.select(true);
            vize_l0::emit_ts!(ts, "{expr_indent}(undefined as unknown as {fallthrough_spread_checker}<__{component_type_name}_Component_{idx}, __{component_type_name}_Props_{idx}>)(");
        } else {
            vize_l0::emit_ts!(ts, "{expr_indent}(undefined as unknown as $FallthroughSpreadChecker<__{component_type_name}_Component_{idx}, __{component_type_name}_Props_{idx}>)(");
        }
        let start = ts.len();
        vize_l0::emit_ts!(ts, "$FallthroughProps_{idx}");
        let range = start..ts.len();
        ts.push_str(");\n");
        range
    });
    // Anchored on the tag *name*, not on `usage.start`, which is the `<` one
    // byte to its left. `vue-tsc` puts a whole-props failure on the name — the
    // #3450 oracle reads `src/Parent.vue(6,12)` for `<template><Child …`, where
    // column 12 is the `C`. Same derivation as the navigation references in
    // `scope::component_prop_navigation`.
    if let Some(src_range) = crate::virtual_ts::component_tag::source_range(
        source_context.template,
        source_context.offset,
        usage,
    ) {
        mappings.push(VizeMapping {
            gen_range: literal_range.start..literal_range.start + 1,
            src_range: src_range.clone(),
            sub_spans: Vec::new(),
        });
        if let Some(gen_range) = fallthrough_argument_range {
            mappings.push(VizeMapping {
                gen_range,
                src_range,
                sub_spans: Vec::new(),
            });
        }
    }

    if usage.vif_guard.is_some() {
        append_chained_vif_guard_close(ts, indent);
    }
}

/// One inferred props-call result, shared with slot-name navigation.
pub(crate) fn slot_navigation_result_name(
    scopes: &vize_croquis::ScopeChain,
    idx: usize,
) -> vize_carton::String {
    let mut name = cstr!("__vize_props_result_{idx}");
    while scopes.iter().any(|scope| scope.has_binding(name.as_str())) {
        name.push('_');
    }
    name
}

/// Emit the inference-only binding a `v-slot` scope reads its payload type
/// from. Native constructors are instantiated directly with the authored props;
/// generated and functional components keep their slot resolver calls.
///
/// The child's slot map is a function of its generic parameters, and the only
/// construct that instantiates those the way `vue-tsc` does is a *call* with
/// the authored props — a type-level probe against the construct signature
/// erases every parameter to its constraint even when the props determine it.
/// Higher-order inference preserves native functional generics, but an
/// intersection of generic and non-generic construct signatures fixes its type
/// parameters too early (#10416). A direct `new C(...args)` preserves overload
/// selection and inference until the props are available. The first-argument
/// instance selector preserves a direct zero-argument construction for an
/// all-zero-argument signature and the exact legacy props construction for
/// every other signature. The selector returns that instance's slots only for
/// native constructors; Vize components retain their authored resolver
/// signature directly.
/// Select one factory signature before inference: overloading the factory
/// erases generics in library declarations whose parameters reference their
/// own setup context (for example vue-virtual-scroller).
///
/// Every mapping this literal would produce is discarded: the identical literal
/// is already emitted, mapped, against the child's prop checker, so an authored
/// prop error is reported exactly once from there. A generated position with no
/// mapping has no authored position and is dropped by the diagnostics path, so
/// this construct is diagnostically inert by construction. The content mapper
/// host reports unmapped positions as they are, so these copies are recorded
/// as inert echoes for it.
///
/// The `v-if` guard is reproduced as a conditional *expression* rather than a
/// statement so the narrowing that guard performs still applies to the props
/// while the binding stays in the enclosing block scope.
pub(crate) fn generate_slot_host_binding(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    binding_name: &str,
    component_ref: &str,
    template_binding_access: &TemplateBindingAccess,
    indent: &str,
    (source_context, hoist_shared_preamble): (ComponentPropSource<'_>, bool),
) {
    let mut discarded = Vec::new();
    let captured =
        constructor_instance::root_slot_scope(source_context.scopes, usage, hoist_shared_preamble)
            .map(|_| constructor_instance::instance_pair_name(binding_name, source_context.scopes));
    if captured.is_some() {
        // Private constructor inputs are not Vue's public $props. The mapped
        // props check owns diagnostics; this line only captures real results.
        vize_l0::emit_ts!(
            ts,
            "{indent}// @ts-ignore Inference-only constructor; authored props checks own diagnostics.\n"
        );
    } else if usage.vif_guard.is_some() {
        vize_l0::emit_ts!(
            ts,
            "{indent}// @ts-ignore Inference-only guard; authored v-if checks own diagnostics.\n"
        );
    }
    if let Some(pair) = &captured {
        constructor_instance::append_capture_open(ts, pair, indent);
        append_captured_constructors_open(ts, component_ref, hoist_shared_preamble);
    } else if hoist_shared_preamble {
        let slot_host_selector =
            crate::virtual_ts::helpers::shared_types::SLOT_HOST_SELECTOR.select(true);
        let slot_constructor =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR.select(true);
        let slot_constructor_without_arguments =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_WITHOUT_ARGUMENTS
                .select(true);
        let slot_constructor_with_arguments =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_WITH_ARGUMENTS.select(true);
        let slot_constructor_instance =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_INSTANCE.select(true);
        vize_l0::emit_ts!(
            ts,
            "{indent}const {binding_name} = (undefined as unknown as {slot_host_selector}<typeof {component_ref}>)((undefined as unknown as <__Z, __P>(withoutArguments: __Z, withArguments: __P) => {slot_constructor_instance}<{slot_constructor}<typeof {component_ref}>, __Z, __P>)(new (undefined as unknown as {slot_constructor_without_arguments}<{slot_constructor}<typeof {component_ref}>>)(), new (undefined as unknown as {slot_constructor_with_arguments}<{slot_constructor}<typeof {component_ref}>>)("
        );
    } else {
        vize_l0::emit_ts!(
            ts,
            "{indent}const {binding_name} = (undefined as unknown as $SlotHostSelector<typeof {component_ref}>)(__vizeSlotConstructorInstance<$SlotConstructor<typeof {component_ref}>>()(new (undefined as unknown as $SlotConstructorWithoutArguments<$SlotConstructor<typeof {component_ref}>>)(), new (undefined as unknown as $SlotConstructorWithArguments<$SlotConstructor<typeof {component_ref}>>)("
        );
    }
    // A `v-else-if` guard restates every earlier branch; only the exclusions
    // its own discriminant test does not imply are narrowing work.
    let narrowed_guard = usage.vif_guard.as_ref().map(|guard| {
        super::implied_guard::drop_implied_exclusions(guard)
            .unwrap_or_else(|| vize_carton::String::from(guard.as_str()))
    });
    let isolated_guard = narrowed_guard
        .as_ref()
        .map(|guard| super::incomplete::isolate_incomplete_expression(guard.as_str()));
    if let Some(guard) = isolated_guard.as_ref() {
        let guard = guard.as_str();
        vize_l0::emit_ts!(ts, "({guard}) ? ");
    }
    append_props_literal(
        ts,
        &mut discarded,
        usage,
        template_binding_access,
        source_context.inert(),
        indent,
    );
    if usage.vif_guard.is_some() {
        ts.push_str(" : (undefined as unknown as never)");
    }
    if let Some(pair) = &captured {
        append_captured_constructors_close(ts, component_ref, hoist_shared_preamble);
        constructor_instance::append_slot_selection(
            ts,
            pair,
            binding_name,
            component_ref,
            indent,
            hoist_shared_preamble,
        );
    } else if hoist_shared_preamble {
        let slot_constructor =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR.select(true);
        let slot_constructor_args =
            crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_ARGS.select(true);
        let slots_factory = crate::virtual_ts::helpers::shared_types::SLOTS_FACTORY.select(true);
        vize_l0::emit_ts!(
            ts,
            ", ...([] as unknown as {slot_constructor_args}<{slot_constructor}<typeof {component_ref}>>))), (undefined as unknown as {slots_factory}<typeof {component_ref}>)({component_ref})("
        );
    } else {
        vize_l0::emit_ts!(
            ts,
            ", ...([] as unknown as $SlotConstructorArgs<$SlotConstructor<typeof {component_ref}>>))), (undefined as unknown as $SlotsFactory<typeof {component_ref}>)({component_ref})("
        );
    }
    if let Some(guard) = isolated_guard.as_ref() {
        // The constructor's props literal inserts a newline. The factory's
        // repeated guard needs its own physical-line suppression: it can be
        // impossible in the already narrowed outer branch (#10660).
        vize_l0::emit_ts!(
            ts,
            "\n{indent}// @ts-ignore Inference-only guard; authored v-if checks own diagnostics.\n{indent}"
        );
        let guard = guard.as_str();
        vize_l0::emit_ts!(ts, "({guard}) ? ");
    }
    append_props_literal(
        ts,
        &mut discarded,
        usage,
        template_binding_access,
        source_context.inert(),
        indent,
    );
    if usage.vif_guard.is_some() {
        ts.push_str(" : (undefined as unknown as never)");
    }
    ts.push_str("));\n");
    vize_l0::emit_ts!(ts, "{indent}void {binding_name};\n");
}

/// Emit only the constructor-instance pair of a slot host, for a slot whose
/// payload nothing reads.
///
/// An unbound slot (`<template #label>`) types its synthetic parameter
/// `unknown`, so it needs no slot selection. The pair is another matter: the
/// root usage's props type reads the actual constructor result through it
/// (see [`constructor_instance::root_slot_scope`]). This writes the same
/// statement the full host binding writes for it, and stops before the slot
/// selection that only the payload would read.
pub(crate) fn generate_slot_constructor_capture(
    ts: &mut crate::virtual_ts::TextBuf,
    usage: &ComponentUsage,
    binding_name: &str,
    component_ref: &str,
    template_binding_access: &TemplateBindingAccess,
    indent: &str,
    (source_context, hoist_shared_preamble): (ComponentPropSource<'_>, bool),
) {
    let pair = constructor_instance::instance_pair_name(binding_name, source_context.scopes);
    vize_l0::emit_ts!(
        ts,
        "{indent}// @ts-ignore Inference-only constructor; authored props checks own diagnostics.\n"
    );
    constructor_instance::append_capture_open(ts, pair.as_str(), indent);
    append_captured_constructors_open(ts, component_ref, hoist_shared_preamble);
    append_props_literal(
        ts,
        &mut Vec::new(),
        usage,
        template_binding_access,
        source_context.inert(),
        indent,
    );
    append_captured_constructors_close(ts, component_ref, hoist_shared_preamble);
    ts.push_str(");\n");
}

/// The two constructions a captured pair records, up to the props literal.
fn append_captured_constructors_open(
    ts: &mut crate::virtual_ts::TextBuf,
    component_ref: &str,
    hoist_shared_preamble: bool,
) {
    let constructor =
        crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR.select(hoist_shared_preamble);
    let without_arguments =
        crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_WITHOUT_ARGUMENTS
            .select(hoist_shared_preamble);
    let with_arguments = crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_WITH_ARGUMENTS
        .select(hoist_shared_preamble);
    vize_l0::emit_ts!(
        ts,
        "new (undefined as unknown as {without_arguments}<{constructor}<typeof {component_ref}>>)(), new (undefined as unknown as {with_arguments}<{constructor}<typeof {component_ref}>>)("
    );
}

/// The constructor tail after the props literal, closing the second `new`.
fn append_captured_constructors_close(
    ts: &mut crate::virtual_ts::TextBuf,
    component_ref: &str,
    hoist_shared_preamble: bool,
) {
    let constructor =
        crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR.select(hoist_shared_preamble);
    let args = crate::virtual_ts::helpers::shared_types::SLOT_CONSTRUCTOR_ARGS
        .select(hoist_shared_preamble);
    vize_l0::emit_ts!(
        ts,
        ", ...([] as unknown as {args}<{constructor}<typeof {component_ref}>>))"
    );
}
