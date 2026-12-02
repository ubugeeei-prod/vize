use vize_l0::{Allocator, Box};
use vize_l2::artifact::OpFamily;
use vize_l2::op::{
    BindingOp, ComponentCallee, ComponentOp, ComponentTransportSpelling, DynamicName, ElementOp,
    FrameworkSelection, Namespace, Op, Region,
};
use vize_relief::{ElementNode, ElementType, Namespace as ReliefNamespace};

use super::native_model::native_model_kind;
use super::slots::{has_slot_content, slot_template_span};
use super::{L2Refusal, ProjectCx, lower_children, lower_props};

pub(super) fn lower_element<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    element: &ElementNode<'a>,
    cx: &mut ProjectCx<impl super::syntax::ProjectionSink>,
) -> Result<Op<'a>, L2Refusal> {
    let native_element_model_kind = native_model_kind(element);
    let props = lower_props(
        allocator,
        &element.props,
        element.tag_type,
        native_element_model_kind,
        cx,
    )?;
    let children = Region {
        ops: lower_children(allocator, source, &element.children, cx)?,
    };
    // A lowercase `<component is={...}>` is Vue's dynamic component, which
    // every backend resolves through `resolveDynamicComponent`, not a
    // native element.
    let dynamic_component = element.tag_type == ElementType::Element
        && element.tag == "component"
        && (props.attributes.iter().any(|attr| attr.name == "is")
            || props.bindings.iter().any(is_binding));
    match element.tag_type {
        ElementType::Element if !dynamic_component => Ok(Op::Element(Box::new_in(
            ElementOp {
                tag: element.tag,
                namespace: namespace(element.ns),
                attributes: props.attributes,
                bindings: props.bindings,
                children,
                span: element.loc.span,
            },
            &allocator,
        ))),
        ElementType::Element | ElementType::Component => {
            cx.observe(OpFamily::SlotCarrier);
            // Relief's existing dynamic selector is a compatibility operation.
            // Its original JSX value-tag role is unavailable here; only the
            // direct AST producer can attach a DirectValue callee.
            let callee = framework_selector(element.tag, &props.attributes, &props.bindings)
                .map_or(
                    ComponentCallee::Asset(element.tag),
                    ComponentCallee::FrameworkSelection,
                );
            let component = Box::new_in(
                ComponentOp {
                    callee,
                    attributes: props.attributes,
                    bindings: props.bindings,
                    children,
                    span: element.loc.span,
                },
                &allocator,
            );
            if dynamic_component {
                cx.syntax.intrinsic_component(&component);
            }
            Ok(Op::Component(component))
        }
        ElementType::Template if has_slot_content(&props.bindings) => {
            cx.observe(OpFamily::SlotCarrier);
            let span = slot_template_span(element.loc.span, &props.bindings);
            let template = Box::new_in(
                ElementOp {
                    tag: element.tag,
                    namespace: namespace(element.ns),
                    attributes: props.attributes,
                    bindings: props.bindings,
                    children,
                    span,
                },
                &allocator,
            );
            cx.syntax.slot_range(&template, element.loc.span);
            Ok(Op::Element(template))
        }
        ElementType::Slot | ElementType::Template => Err(L2Refusal::UnsupportedElement),
    }
}

fn framework_selector(
    name: &str,
    attributes: &[vize_l2::op::Attribute<'_>],
    bindings: &[BindingOp<'_>],
) -> Option<FrameworkSelection> {
    let spelling = match name {
        "component" => ComponentTransportSpelling::Lowercase,
        "Component" => ComponentTransportSpelling::Capitalized,
        _ => return None,
    };
    let selected = if let Some(index) = bindings.iter().position(is_binding) {
        FrameworkSelection::binding(bindings, index).ok()?
    } else {
        let index = attributes
            .iter()
            .position(|attribute| attribute.name == "is")?;
        FrameworkSelection::attribute(attributes, index).ok()?
    };
    Some(selected.with_transport_spelling(spelling))
}

fn is_binding(binding: &BindingOp<'_>) -> bool {
    matches!(binding, BindingOp::Bind(bind) if matches!(bind.name, Some(DynamicName::Static("is"))))
}

const fn namespace(namespace: ReliefNamespace) -> Namespace {
    match namespace {
        ReliefNamespace::Html => Namespace::Html,
        ReliefNamespace::Svg => Namespace::Svg,
        ReliefNamespace::MathMl => Namespace::MathMl,
    }
}
