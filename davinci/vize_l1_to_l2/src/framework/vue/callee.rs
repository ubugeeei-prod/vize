//! Resolve the explicit framework selector while its producer owns the props.

use vize_l2::op::{
    Attribute, BindingOp, ComponentTransportSpelling, DynamicName, FrameworkSelection,
};

/// Preserve the historical binding-before-static selection order and spelling.
/// This is producer policy, never reconstruction from a raw transport page.
pub(crate) fn framework_selector(
    name: &str,
    attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
) -> Option<FrameworkSelection> {
    let spelling = match name {
        "component" => ComponentTransportSpelling::Lowercase,
        "Component" => ComponentTransportSpelling::Capitalized,
        _ => return None,
    };
    let selection = if let Some(index) = bindings.iter().position(|binding| match binding {
        BindingOp::Bind(bind) => {
            matches!(bind.name, Some(DynamicName::Static("is"))) && bind.value.is_some()
        }
        BindingOp::VueSync(sync) => sync.name == "is",
        _ => false,
    }) {
        FrameworkSelection::binding(bindings, index).ok()?
    } else {
        let index = attributes
            .iter()
            .position(|attribute| attribute.name == "is")?;
        FrameworkSelection::attribute(attributes, index).ok()?
    };
    Some(selection.with_transport_spelling(spelling))
}
