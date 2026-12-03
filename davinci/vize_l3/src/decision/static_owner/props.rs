//! Static prop eligibility reads the retained L2 expressions directly.

use vize_l2::{
    analysis::constant_expression::is_self_bound_constant,
    op::{Attribute, BindingOp, DynamicName, SlotOp},
};

pub(super) fn all(attributes: &[Attribute<'_>], bindings: &[BindingOp<'_>]) -> bool {
    !attributes.iter().any(|attribute| attribute.name == "ref") && bindings.iter().all(binding)
}

fn binding(binding: &BindingOp<'_>) -> bool {
    let BindingOp::Bind(bind) = binding else {
        return false;
    };
    let Some(DynamicName::Static(name)) = &bind.name else {
        return false;
    };
    if bind
        .modifiers
        .iter()
        .any(|modifier| !matches!(*modifier, "camel" | "prop" | "attr"))
    {
        return false;
    }
    // Keep the existing precedence: camel, then prop, then attr. The ref/class
    // check observes the resulting key, so .ref and ^class remain eligible.
    let camel = bind.modifiers.contains(&"camel");
    let prefixed = !camel && (bind.modifiers.contains(&"prop") || bind.modifiers.contains(&"attr"));
    let reserved = if camel {
        matches!(vize_l0::camelize(name).as_str(), "ref" | "class")
    } else {
        !prefixed && matches!(*name, "ref" | "class")
    };
    !reserved && bind.value.as_ref().is_some_and(is_self_bound_constant)
}

pub(super) fn slot(slot: &SlotOp<'_>) -> bool {
    let name = match &slot.name {
        DynamicName::Static(_) => true,
        DynamicName::Dynamic(expression) => is_self_bound_constant(expression),
    };
    name && all(&slot.attributes, &slot.bindings)
}

#[cfg(feature = "template-queries")]
pub(super) enum PropsBlocker {
    RefAttribute,
    Binding {
        op: &'static str,
        rule: Option<&'static str>,
    },
}

#[cfg(feature = "template-queries")]
pub(super) fn props_blocker(
    attributes: &[Attribute<'_>],
    bindings: &[BindingOp<'_>],
) -> Option<PropsBlocker> {
    if attributes.iter().any(|attribute| attribute.name == "ref") {
        return Some(PropsBlocker::RefAttribute);
    }
    bindings
        .iter()
        .find_map(binding_blocker)
        .map(|(op, rule)| PropsBlocker::Binding { op, rule })
}

#[cfg(feature = "template-queries")]
fn binding_blocker(binding: &BindingOp<'_>) -> Option<(&'static str, Option<&'static str>)> {
    let bind_rule = |rule| Some(("ui.bind", Some(rule)));
    let BindingOp::Bind(bind) = binding else {
        return Some((binding.mnemonic(), None));
    };
    let Some(DynamicName::Static(name)) = &bind.name else {
        return bind_rule("dynamic-name");
    };
    if bind
        .modifiers
        .iter()
        .any(|modifier| !matches!(*modifier, "camel" | "prop" | "attr"))
    {
        return bind_rule("modifier");
    }
    // Keep the existing precedence: camel, then prop, then attr. The ref/class
    // check observes the resulting key, so .ref and ^class remain eligible.
    let camel = bind.modifiers.contains(&"camel");
    let prefixed = !camel && (bind.modifiers.contains(&"prop") || bind.modifiers.contains(&"attr"));
    let reserved = if camel {
        matches!(vize_l0::camelize(name).as_str(), "ref" | "class")
    } else {
        !prefixed && matches!(*name, "ref" | "class")
    };
    if reserved {
        return bind_rule("reserved-key");
    }
    let Some(value) = &bind.value else {
        return bind_rule("no-value");
    };
    if is_self_bound_constant(value) {
        None
    } else {
        bind_rule("non-constant")
    }
}
