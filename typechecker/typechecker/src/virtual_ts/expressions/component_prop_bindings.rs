//! Shared extraction and merging for generated component class/style bindings.

use super::component_props::is_checkable_prop;
use super::prop_sources::{append_prop_value, generated_prop_value};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use vize_carton::String;
use vize_semantic::croquis::{ComponentUsage, PassedProp};

pub(super) fn collect_generated_class_bindings<'a>(
    usage: &'a ComponentUsage,
    template_binding_access: &TemplateBindingAccess,
) -> Vec<(&'a PassedProp, String)> {
    collect_generated_named_bindings(usage, template_binding_access, "class")
}

pub(super) fn collect_generated_named_bindings<'a>(
    usage: &'a ComponentUsage,
    template_binding_access: &TemplateBindingAccess,
    name: &str,
) -> Vec<(&'a PassedProp, String)> {
    usage
        .props
        .iter()
        .filter(|prop| {
            is_checkable_prop(prop)
                && prop.name.as_str() == name
                && !overridden_component_binding(usage, prop)
        })
        .filter_map(|prop| {
            generated_prop_value(prop, template_binding_access).map(|value| (prop, value))
        })
        .collect()
}

/// vue-tsc checks the last authored class when a component has both
/// `class` and `:class`. Vue normalizes the merged classes at runtime, so
/// checking an intermediate array against a string prop is spurious (#14922).
/// A later static style also takes precedence over a bound style (#13236).
pub(crate) fn overridden_component_binding(usage: &ComponentUsage, prop: &PassedProp) -> bool {
    if prop.name_is_dynamic || !matches!(prop.name.as_str(), "class" | "style") {
        return false;
    }
    usage.props.iter().any(|later| {
        later.start > prop.start
            && !later.name_is_dynamic
            && later.name == prop.name
            && if prop.is_dynamic {
                !later.is_dynamic
            } else {
                prop.name.as_str() == "class" && later.is_dynamic && later.value.is_some()
            }
    })
}

pub(super) fn merged_class_binding_value(
    bindings: &[(&PassedProp, String)],
    mut ranges: Option<&mut Vec<std::ops::Range<usize>>>,
) -> Option<String> {
    match bindings {
        [] => None,
        [(_, value)] => {
            if let Some(ranges) = ranges.as_mut() {
                ranges.push(0..value.len());
            }
            Some(value.clone())
        }
        _ => {
            let mut value = crate::virtual_ts::TextBuf::default();
            value.push('[');
            for (index, (_, binding_value)) in bindings.iter().enumerate() {
                if index > 0 {
                    value.push_str(", ");
                }
                let generated = append_prop_value(&mut value, binding_value.as_str());
                if let Some(ranges) = ranges.as_mut() {
                    ranges.push(generated);
                }
            }
            value.push(']');
            Some(value.into_compact())
        }
    }
}
