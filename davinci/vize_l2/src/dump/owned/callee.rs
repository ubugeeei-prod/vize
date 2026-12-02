//! One-way projection onto the frozen role-free component transport.

use alloc::vec::Vec;
use vize_l0::String;

use super::{Bind, Binding, Component, Name, own_attribute, own_region};
use super::{binding::own_binding, expr::own_expr};
use crate::op::{ComponentCallee, ComponentOp};

pub(super) fn project(component: &ComponentOp<'_>) -> Component {
    let name = match &component.callee {
        ComponentCallee::Asset(name)
        | ComponentCallee::ResolvedAssetSlots(name)
        | ComponentCallee::ResolvedAssetArray(name) => *name,
        ComponentCallee::DirectValue(_, _) => "component",
        ComponentCallee::FrameworkSelection(selection) => selection.transport_spelling().name(),
        ComponentCallee::RuntimeValue(crate::op::ComponentRuntimeValue::Fragment, _) => "Fragment",
    };
    let mut bindings =
        Vec::with_capacity(component.bindings.len() + component.callee.attached_count());
    if let ComponentCallee::DirectValue(value, _) = &component.callee {
        bindings.push(Binding::Bind(Bind {
            name: Some(Name::Static(String::from("is"))),
            modifiers: Vec::new(),
            value: Some(own_expr(&value.expression)),
            span: value.span,
        }));
    }
    bindings.extend(component.bindings.iter().map(own_binding));
    Component {
        name: String::from(name),
        attributes: component.attributes.iter().map(own_attribute).collect(),
        bindings,
        children: own_region(&component.children),
        span: component.span,
    }
}
