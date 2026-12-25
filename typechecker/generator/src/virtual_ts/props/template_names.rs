use vize_carton::{FxHashSet, String};
use vize_semantic::Croquis;

use super::super::helpers::is_reserved_identifier;
use super::template_bindings::should_skip_template_prop_binding;
use super::{strip_outer_angle_brackets, type_reference_lookup_key};

pub(crate) fn collect_template_prop_names(summary: &Croquis) -> FxHashSet<String> {
    let mut names = FxHashSet::default();
    let props = summary.macros.props();
    let type_properties = summary
        .macros
        .define_props()
        .and_then(|m| m.type_args.as_ref())
        .map(|type_args| {
            let type_name = strip_outer_angle_brackets(type_args.trim());
            summary
                .types
                .extract_properties(type_reference_lookup_key(type_name))
        })
        .unwrap_or_default();

    // A re-exported props type can be opaque to local property extraction.
    // Keep reserved template references on the typed props receiver so tsc
    // can check them even when no local declaration enumerates the keys.
    if summary
        .macros
        .define_props()
        .is_some_and(|m| m.type_args.is_some())
    {
        for reference in super::super::script_facts::undefined_refs(summary) {
            insert_reserved_prop_name(summary, &mut names, reference.name.as_str());
        }
    }

    for prop in &type_properties {
        insert_reserved_prop_name(summary, &mut names, prop.name.as_str());
    }
    if !props.is_empty() {
        for prop in props {
            insert_reserved_prop_name(summary, &mut names, prop.name.as_str());
        }
    }

    for model in summary.macros.models() {
        insert_reserved_prop_name(summary, &mut names, model.name.as_str());
    }

    for usage in vize_semantic::facts::component_usage_slice(summary) {
        for prop in &usage.props {
            if !prop.name_is_dynamic
                && prop.is_dynamic
                && prop
                    .value
                    .as_ref()
                    .is_some_and(|value| value.as_str() == prop.name.as_str())
            {
                insert_reserved_prop_name(summary, &mut names, prop.name.as_str());
            }
        }
    }

    names
}

fn insert_reserved_prop_name(summary: &Croquis, names: &mut FxHashSet<String>, name: &str) {
    if should_skip_template_prop_binding(summary, name) || !is_reserved_identifier(name) {
        return;
    }
    names.insert(name.into());
}
