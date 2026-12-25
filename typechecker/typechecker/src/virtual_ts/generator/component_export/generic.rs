use crate::virtual_ts::generated_names as names;
use vize_carton::{String, append, cstr};

pub(super) fn slot_resolvers(
    summary: &vize_semantic::Croquis,
    declaration: &str,
    names: &str,
    generic: bool,
    props: &str,
) -> String {
    let mut fields = slot_resolver_field(declaration, names, generic, props);
    if generic {
        fields.push_str(&keyed_slot_resolver_field(
            summary,
            declaration,
            names,
            props,
        ));
    }
    fields
}

/// The child-side slot resolver a parent's `v-slot` scope calls to instantiate
/// this component's generic parameters from the authored props (#4147).
///
/// Only a generic component whose `Slots` alias actually takes those parameters
/// needs it: everywhere else the parent's structural `$slots` probe already
/// yields the exact declared slot map, and a resolver would be an unreferenced
/// widening of the public shape. This inference-only probe accepts partial props;
/// the separate component call checks whether required props are present.
/// Synthetic `= any` defaults are removed so an uninferable call argument falls
/// back to its constraint, exactly as it does through `vue-tsc`'s own generic
/// component signature. Authored defaults such as `U = T` stay intact because
/// they are part of that signature and can determine the slot payload even when
/// no prop directly mentions the parameter.
pub(super) fn slot_resolver_field(
    generic_decl: &str,
    generic_names: &str,
    slots_is_generic: bool,
    props_type: &str,
) -> String {
    if !slots_is_generic {
        return String::default();
    }
    let resolver_decl = generic_decl;
    let (partial, record, slots) = (
        names::lib("Partial"),
        names::lib("Record"),
        names::declared("$Slots"),
    );
    // Slot-name navigation also reads the open instantiation, where a name
    // that depends on a type argument stays accepted.
    let mut open_arguments = String::default();
    for index in 0..generic_names.split(',').count() {
        open_arguments.push_str(if index == 0 { "any" } else { ", any" });
    }
    cstr!(
        "__vizeResolveSlots?: <{resolver_decl}>(props: {partial}<{props_type}<{generic_names}>> & {record}<string, unknown>) => {slots}<{generic_names}>; readonly __vizeOpenSlots?: {slots}<{open_arguments}>; "
    )
}

/// A value-level name selection retains the correlation that indexing an
/// intersection of generic mapped callbacks can erase. Expand only complete,
/// disjoint authored contracts; every other component keeps the existing map.
fn keyed_slot_resolver_field(
    summary: &vize_semantic::Croquis,
    generic_decl: &str,
    generic_names: &str,
    props_type: &str,
) -> String {
    let Some(expression) = summary
        .macros
        .define_slots()
        .and_then(|call| call.type_args.as_deref())
    else {
        return String::default();
    };
    let expression = expression
        .strip_prefix('<')
        .and_then(|s| s.strip_suffix('>'))
        .unwrap_or(expression);
    let Some(world) = summary.types.resolved_world() else {
        return String::default();
    };
    let (resolved, parameter_counts) =
        world.resolve_slot_signatures_with_parameter_counts(expression, generic_decl);
    if !resolved.complete || !resolved.has_pattern_keys {
        return String::default();
    }
    let (partial, record) = (names::lib("Partial"), names::lib("Record"));
    let mut field = cstr!(
        "readonly __vizeResolveSlot?: <{generic_decl}>(props: {partial}<{props_type}<{generic_names}>> & {record}<string, unknown>) => {{ "
    );
    // Return the slot member itself: an authored method keeps the bivariant
    // parameter check that annotated scopes rely on.
    for (signature, count) in resolved.signatures.into_iter().zip(parameter_counts) {
        let (key, payload) = (signature.key_type, signature.payload_type);
        if count == 0 {
            if signature.method {
                append!(
                    field,
                    "(name: {key}): {{ __vizeSlot(): any }}[\"__vizeSlot\"]; "
                );
            } else {
                append!(field, "(name: {key}): () => any; ");
            }
        } else if signature.method {
            append!(
                field,
                "(name: {key}): {{ __vizeSlot(props: {payload}): any }}[\"__vizeSlot\"]; "
            );
        } else {
            append!(field, "(name: {key}): (props: {payload}) => any; ");
        }
    }
    field.push_str("(name: string): unknown; }; ");
    field
}

/// The prop parameter a parent's template calls on a generic child.
///
/// Keep the declared props intact: optionalizing them loses required-prop
/// diagnostics and mapped key witnesses can prevent generic inference. They accept Vue's global
/// HTML attr surface (`id`, camelized `aria-*`, `data*`, etc.) even when the
/// generated child is closed, matching the strict non-generic checker. What
/// they must not need is an unconditional string index when unknown props are
/// checked: generated parents already know whether this generated child can
/// fall attributes through. With `checkUnknownProps` off (vue-tsc's default),
/// the tail stays open even when `inheritAttrs: false` leaves no target (#11446).
/// Keep the generic fallthrough tail value-open: intersecting native element
/// props here makes declared component props such as `color` collide with DOM
/// attributes, while non-generic usages still get value-sensitive fallthrough
/// checks from their per-prop aliases.
pub(super) fn generic_check_props_param(
    generic_names: &str,
    fallthrough_props_ref: Option<&str>,
    props_type: &str,
    check_unknown_props: bool,
    check_unknown_fallthrough_props: bool,
    strict_component_attrs: bool,
) -> String {
    let mut param = cstr!(
        "{props_type}<{generic_names}> & import('vue').VNodeProps & import('vue').AllowedComponentProps & import('vue').ComponentCustomProps"
    );
    let record = names::lib("Record");
    if !strict_component_attrs {
        param.push_str(" & ");
        param.push_str(&names::helper("$ComponentGlobalHtmlAttrs", &[]));
    }
    if !check_unknown_props {
        append!(param, " & {record}<string, unknown>");
        return param;
    }
    if let Some(fallthrough) = fallthrough_props_ref {
        if check_unknown_fallthrough_props || strict_component_attrs {
            // The shared alias computes the witness once per surface instead of
            // once per instantiation of this generic signature.
            let witness = names::helper("$FallthroughKeyWitness", &[""]);
            append!(param, " & {witness}<{fallthrough}>[0]");
        } else {
            append!(param, " & {record}<string, unknown>");
        }
    }
    param
}

#[cfg(test)]
mod tests {
    use super::generic_check_props_param;
    #[test]
    fn explicit_strict_generic_contract_closes_only_the_arbitrary_fallthrough_tail() {
        let closed = "Props<T> & import('vue').VNodeProps & import('vue').AllowedComponentProps & import('vue').ComponentCustomProps & $ComponentGlobalHtmlAttrs";
        assert_eq!(
            generic_check_props_param(
                "T",
                Some("Partial<$NativeElement<\"span\">>"),
                "Props",
                true,
                true,
                false
            ),
            vize_shared_lib::cstr!(
                "{closed} & $FallthroughKeyWitness<Partial<$NativeElement<\"span\">>>[0]"
            )
        );
        assert_eq!(
            generic_check_props_param(
                "T",
                Some("Partial<$NativeElement<\"span\">>"),
                "Props",
                true,
                false,
                false
            ),
            vize_shared_lib::cstr!("{closed} & Record<string, unknown>")
        );
        assert_eq!(
            generic_check_props_param("T", None, "Props", true, true, false),
            closed
        );
        assert_eq!(
            generic_check_props_param("T", None, "Props", true, false, false),
            closed
        );
    }
    #[test]
    fn unchecked_unknown_props_keep_the_generic_tail_open_without_a_target() {
        let open = "Props<T> & import('vue').VNodeProps & import('vue').AllowedComponentProps & import('vue').ComponentCustomProps & $ComponentGlobalHtmlAttrs & Record<string, unknown>";
        for fallthrough in [None, Some("Partial<$NativeElement<\"span\">>")] {
            assert_eq!(
                generic_check_props_param("T", fallthrough, "Props", false, false, false),
                open
            );
        }
    }
    #[test]
    fn strict_component_attrs_keeps_only_declared_public_and_inferred_keys() {
        let declared = "Props<T> & import('vue').VNodeProps & import('vue').AllowedComponentProps & import('vue').ComponentCustomProps";
        assert_eq!(
            generic_check_props_param("T", None, "Props", true, false, true),
            declared
        );
        assert_eq!(
            generic_check_props_param(
                "T",
                Some("Partial<$NativeElement<\"div\">>"),
                "Props",
                true,
                false,
                true
            ),
            vize_shared_lib::cstr!(
                "{declared} & $FallthroughKeyWitness<Partial<$NativeElement<\"div\">>>[0]"
            )
        );
    }
}
