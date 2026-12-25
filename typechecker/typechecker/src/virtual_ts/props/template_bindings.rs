use vize_carton::{FxHashSet, String};
use vize_semantic::macros::PropDefinition;
use vize_semantic::macros::PropsDestructuredBindings;
use vize_semantic::{BindingType, Croquis};

use super::mappings::PropBindingMappings;

#[inline]
pub(super) fn should_skip_template_prop_binding(summary: &Croquis, prop_name: &str) -> bool {
    is_define_props_destructure_local(summary.macros.props_destructure(), prop_name)
        || super::super::script_facts::binding_type(summary, prop_name)
            .is_some_and(|binding_type| !matches!(binding_type, BindingType::Props))
}

pub(super) fn should_skip_template_prop_binding_with_type(
    summary: &Croquis,
    prop_name: &str,
    binding_type: Option<BindingType>,
) -> bool {
    is_define_props_destructure_local(summary.macros.props_destructure(), prop_name)
        || binding_type.is_some_and(|binding_type| !matches!(binding_type, BindingType::Props))
}

fn is_define_props_destructure_local(
    destructure: Option<&PropsDestructuredBindings>,
    prop_name: &str,
) -> bool {
    // `{ foo: bar }` binds the local `bar` only. The declared prop name `foo`
    // stays in the template. Skip a declared name only when the pattern
    // actually binds that identifier (shorthand, rest, or a local that shadows it).
    destructure.is_some_and(|destructure| {
        destructure.rest_id.as_deref() == Some(prop_name)
            || destructure
                .bindings
                .values()
                .any(|binding| binding.local.as_str() == prop_name)
    })
}

pub(super) fn emit_macro_template_prop_bindings(
    ts: &mut crate::virtual_ts::TextBuf,
    binding_mappings: &mut PropBindingMappings<'_>,
    props_object_binding: &str,
    props_type_ref: &str,
    props: &[PropDefinition],
    defaulted_prop_names: &FxHashSet<String>,
    emitted_names: &mut FxHashSet<String>,
) {
    for prop in props {
        if emitted_names.contains(prop.name.as_str())
            || should_skip_template_prop_binding(binding_mappings.summary(), prop.name.as_str())
        {
            continue;
        }
        binding_mappings.emit(
            ts,
            props_object_binding,
            props_type_ref,
            prop.name.as_str(),
            defaulted_prop_names.contains(&prop.name),
        );
        emitted_names.insert(prop.name.as_str().into());
    }
}
