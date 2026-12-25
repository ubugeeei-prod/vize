//! Derived element queries shared by every backend.

use super::MarkupElement;
use crate::markup::attribute::MarkupAttribute;
use crate::markup::binding::{MarkupBinding, MarkupBindingKind};
use crate::markup::element::MarkupElementInner;
use crate::markup::l2::binding::opens_v_pre;
use crate::markup::l2::surface::{SurfaceDirective, attr_span};
use crate::markup::l2::{L2ElementOp, L2Markup};
use crate::markup::node::MarkupNode;
use vize_ast::ElementNode;
pub(in crate::markup) use vize_ir_l1::framework::vue::version::v3::is_component_tag;
use vize_shared_lib::String;

impl<'a> MarkupElement<'a> {
    /// Find the first binding matching a [`MarkupBindingKind`] and argument
    /// name, e.g. a `v-bind:key` / `:key` (`Bind` + `"key"`) or a `@click` /
    /// `onClick` (`On` + `"click"`).
    pub fn binding(&self, kind: MarkupBindingKind, arg: &str) -> Option<MarkupBinding<'a>> {
        let mut found = None;
        self.walk_bindings_named(arg, &mut |binding| {
            if found.is_none() && binding.kind() == kind && binding.arg_name_eq(arg) {
                found = Some(binding);
            }
        });
        found
    }

    /// Whether this element has a `key` binding (`:key` / `key` / `key={…}`),
    /// the cross-backend version of the `v-for` key check.
    pub fn has_key_binding(&self) -> bool {
        let mut found = false;
        self.walk_bindings_named("key", &mut |binding| {
            if binding.is_key() {
                found = true;
            }
        });
        found
    }

    /// Check whether this element matches the given tag name.
    pub fn is_tag(&self, expected: &str) -> bool {
        self.tag().eq_ignore_ascii_case(expected)
    }

    /// Get a static attribute by name.
    pub fn static_attribute(&self, name: &str) -> Option<MarkupAttribute<'a>> {
        if !self.may_name(name) {
            return None;
        }
        let mut matched = None;
        self.walk_attributes(&mut |attr| {
            if matched.is_none() && attr.name_eq(name) && !attr.is_dynamic() {
                matched = Some(attr);
            }
        });
        matched
    }

    /// Check if a named static attribute exists.
    pub fn has_static_attribute(&self, name: &str) -> bool {
        self.static_attribute(name).is_some()
    }

    /// Check if a directive with the given normalized name exists.
    pub fn has_directive(&self, name: &str) -> bool {
        let mut found = false;
        self.walk_directives(&mut |directive| {
            if directive.name_eq(name) {
                found = true;
            }
        });
        found
    }

    /// Whether this element itself spells `v-for`, including the directive
    /// consumed into an L2 list scope. An enclosing list is not evidence.
    /// Frozen `v-pre` spellings are plain attributes, as in the original parse.
    pub(crate) fn has_own_v_for(&self) -> bool {
        let authored = |element: &vize_ir_l1::markup::Element<'_>| {
            element.open.attrs.iter().any(|attribute| {
                SurfaceDirective::parse(attribute.name.text)
                    .is_some_and(|directive| directive.name == "for")
            })
        };
        match self.inner {
            MarkupElementInner::Relief(element) => element.props.iter().any(|prop| {
                matches!(prop, vize_ast::PropNode::Directive(directive) if directive.name == "for")
            }),
            MarkupElementInner::Authored { element, frozen, .. }
            | MarkupElementInner::L2 {
                surface: Some(element),
                frozen,
                ..
            } => !frozen && authored(element),
            MarkupElementInner::L2Carrier { element, doc, span, .. } => {
                !doc.frozen_at(span.start) && authored(element)
            }
            // A source-less JSX projection retains attached directives. A
            // surrounding lowered `.map()` must not exempt a child template.
            MarkupElementInner::L2 { surface: None, .. } => self.has_directive("for"),
        }
    }

    /// Check if this element contains a bound attribute for the given arg name.
    pub fn has_bound_attribute(&self, name: &str) -> bool {
        if !self.may_name(name) {
            return false;
        }
        let mut found = false;
        self.walk_directives(&mut |directive| {
            if directive.name_eq("bind") && directive.arg_name_eq(name) {
                found = true;
            }
        });
        found
    }

    /// Concatenate direct text child nodes.
    pub fn direct_text_content(&self) -> String {
        let mut text = String::default();
        self.walk_children(&mut |child| {
            if let MarkupNode::Text(text_node) = child {
                text.push_str(text_node.content());
            }
        });
        text
    }

    /// The backing `vize_ast` element, when this element was projected from
    /// a Vue template. Lets a migrating rule fall back to concrete-node helpers
    /// for template-only cases while still sharing one entry point.
    pub fn as_relief(&self) -> Option<&'a ElementNode<'a>> {
        match self.inner {
            MarkupElementInner::Relief(node) => Some(node),
            _ => None,
        }
    }
}

/// Whether an L2 `template` op is a Vue special template (`v-slot` carrier, or
/// an authored `v-if` / `v-else-if` / `v-else` / `v-for` spelling the lowering
/// kept the op for) — Relief's `ElementType::Template` rule.
pub(super) fn l2_template_is_special(
    op: L2ElementOp<'_>,
    surface: Option<&vize_ir_l1::markup::Element<'_>>,
    doc: &L2Markup<'_>,
) -> bool {
    match surface {
        Some(element) => {
            // The retained parser classifies the opening boundary before
            // freezing its attributes. Inherited raw headers are already plain.
            let opening_v_pre = opens_v_pre(doc, element, op.attributes());
            element.open.attrs.iter().any(|attr| {
                SurfaceDirective::parse(attr.name.text)
                    .is_some_and(|directive| directive.is_structural() || directive.name == "slot")
                    && (opening_v_pre
                        || !op
                            .attributes()
                            .iter()
                            .any(|kept| kept.span == attr_span(doc.source, attr)))
            })
        }
        None => op
            .bindings()
            .iter()
            .any(|binding| matches!(binding, vize_ir_l2::op::BindingOp::SlotContent(_))),
    }
}
