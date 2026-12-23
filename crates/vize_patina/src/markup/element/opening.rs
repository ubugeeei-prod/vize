//! Opening-tag projections for each markup backend.

use super::{MarkupElement, MarkupElementInner};
use crate::markup::l2::binding::{L2Item, walk_items};
use crate::markup::l2::surface::SurfaceDirective;
use crate::markup::{MarkupAttribute, MarkupBinding, MarkupDirective, relief_scopes};
use vize_relief::PropNode;

impl<'a> MarkupElement<'a> {
    /// Visit static attributes on this element.
    pub fn walk_attributes(&self, visitor: &mut impl FnMut(MarkupAttribute<'a>)) {
        match self.inner {
            MarkupElementInner::Authored {
                element,
                doc,
                frozen,
                opens_v_pre,
                ..
            } => {
                super::super::authored::walk_attributes(element, doc, frozen, opens_v_pre, visitor);
            }
            MarkupElementInner::Relief(node) => {
                for prop in &node.props {
                    if let PropNode::Attribute(attr) = prop {
                        visitor(MarkupAttribute::from_relief(attr));
                    }
                }
            }
            MarkupElementInner::L2 {
                op,
                doc,
                surface: Some(element),
                frozen: true,
                ..
            } => {
                let opens_v_pre =
                    super::super::l2::binding::opens_v_pre(doc, element, op.attributes());
                super::super::authored::walk_attributes(element, doc, true, opens_v_pre, visitor);
            }
            MarkupElementInner::L2 { doc, .. } | MarkupElementInner::L2Carrier { doc, .. } => self
                .walk_l2_items(&mut |item| match item {
                    L2Item::Attribute { attribute, doc } => {
                        visitor(MarkupAttribute::from_l2(attribute, doc));
                    }
                    L2Item::Surface { attr, doc } if !item.is_directive() => {
                        visitor(MarkupAttribute::from_surface(attr, doc));
                    }
                    // L2 consumes legacy plain `slot-scope` / `scope` attrs
                    // into a VueSlotScope op. They remain authored static
                    // attributes on L1 and belong in this projection.
                    L2Item::Binding(binding) => {
                        if let Some(attr) = binding.surface
                            && SurfaceDirective::parse(attr.name.text).is_none()
                        {
                            visitor(MarkupAttribute::from_surface(attr, doc));
                        }
                    }
                    L2Item::Surface { .. } => {}
                }),
        }
    }

    /// Visit directives on this element.
    ///
    /// For Vue templates this yields the explicit `v-*` directives except the
    /// structural ones, which the facade consumes into scopes. For JSX,
    /// directive-like attributes — events (`onClick`) and dynamic bindings
    /// (`class={…}`) — are projected as directives too, so a rule that reasons
    /// over [`MarkupDirective`] behaves consistently across backends. Plain
    /// static JSX attributes (`id="x"`) are *not* directives; use
    /// [`Self::walk_attributes`] or [`Self::walk_bindings`] for those.
    pub fn walk_directives(&self, visitor: &mut impl FnMut(MarkupDirective<'a>)) {
        match self.inner {
            MarkupElementInner::Authored {
                element,
                doc,
                frozen,
                ..
            } => {
                if !frozen {
                    for attr in &element.open.attrs {
                        if super::super::authored::is_directive(attr) {
                            visitor(MarkupDirective::from_surface(attr, doc));
                        }
                    }
                }
            }
            MarkupElementInner::Relief(node) => {
                for prop in &node.props {
                    if let PropNode::Directive(dir) = prop
                        && !relief_scopes::is_structural_directive(dir)
                    {
                        visitor(MarkupDirective::from_relief(dir));
                    }
                }
            }
            MarkupElementInner::L2 { frozen: true, .. } => {}
            MarkupElementInner::L2 { .. } | MarkupElementInner::L2Carrier { .. } => self
                .walk_l2_items(&mut |item| match item {
                    L2Item::Binding(binding) => visitor(MarkupDirective::from_l2(binding)),
                    L2Item::Surface { attr, doc } if item.is_directive() => {
                        visitor(MarkupDirective::from_surface(attr, doc));
                    }
                    L2Item::Attribute { .. } | L2Item::Surface { .. } => {}
                }),
        }
    }

    /// Visit every *binding* on this element in source order.
    ///
    /// A [`MarkupBinding`] is the normalized, backend-neutral view of anything
    /// written on the opening tag: plain attributes, `v-bind` (including
    /// `:key` shorthand), events (`v-on` / `onClick`), `v-model`, and custom
    /// directives. This is the projection most rules should target, because the
    /// same closure then runs unchanged over Vue templates and JSX/TSX.
    pub fn walk_bindings(&self, visitor: &mut impl FnMut(MarkupBinding<'a>)) {
        match self.inner {
            MarkupElementInner::Authored {
                element,
                doc,
                frozen,
                opens_v_pre,
                ..
            } => super::super::authored::walk_bindings(element, doc, frozen, opens_v_pre, visitor),
            MarkupElementInner::Relief(node) => {
                for prop in &node.props {
                    match prop {
                        PropNode::Attribute(attr) => {
                            visitor(MarkupBinding::from_relief_attribute(attr));
                        }
                        PropNode::Directive(dir)
                            if !relief_scopes::is_structural_directive(dir) =>
                        {
                            visitor(MarkupBinding::from_relief_directive(dir));
                        }
                        PropNode::Directive(_) => {}
                    }
                }
            }
            MarkupElementInner::L2 {
                op,
                doc,
                surface: Some(element),
                frozen: true,
                ..
            } => {
                let opens_v_pre =
                    super::super::l2::binding::opens_v_pre(doc, element, op.attributes());
                super::super::authored::walk_bindings(element, doc, true, opens_v_pre, visitor);
            }
            MarkupElementInner::L2 { .. } | MarkupElementInner::L2Carrier { .. } => {
                self.walk_l2_items(&mut |item| visitor(MarkupBinding::from_l2_item(item)));
            }
        }
    }

    /// [`Self::walk_bindings`] for a visitor that only acts on bindings whose
    /// [`MarkupBinding::arg_name`] is `name` in some ASCII case.
    pub(crate) fn walk_bindings_named(
        &self,
        name: &str,
        visitor: &mut impl FnMut(MarkupBinding<'a>),
    ) {
        if self.may_name(name) {
            self.walk_bindings(visitor);
        }
    }

    /// Whether something on the opening tag can be named `name`, ignoring
    /// ASCII case. `true` when the tag was not matched ahead of the rules.
    #[inline]
    pub(in crate::markup) fn may_name(&self, name: &str) -> bool {
        match self.inner {
            MarkupElementInner::L2 {
                opening: Some(opening),
                ..
            } => opening.may_name(name),
            _ => true,
        }
    }

    /// Whether the opening tag can hold an event handler. `true` when the tag
    /// was not matched ahead of the rules.
    #[inline]
    pub(crate) fn may_have_handlers(&self) -> bool {
        match self.inner {
            MarkupElementInner::L2 {
                opening: Some(opening),
                ..
            } => opening.has_handlers,
            _ => true,
        }
    }

    /// Visit the structural directives (`v-if`, `v-else-if`, `v-else`,
    /// `v-for`) written on this Vue element, in source order.
    ///
    /// [`Self::walk_bindings`] leaves them out because the facade consumes them
    /// into scopes. A rule that checks an authored directive value by name
    /// reads them here. A frozen (`v-pre`) element keeps them as plain
    /// attributes, and JSX has none, so both yield nothing.
    pub fn walk_structural_bindings(&self, visitor: &mut impl FnMut(MarkupBinding<'a>)) {
        match self.inner {
            MarkupElementInner::Relief(node) => {
                for prop in &node.props {
                    if let PropNode::Directive(dir) = prop
                        && relief_scopes::is_structural_directive(dir)
                    {
                        visitor(MarkupBinding::from_relief_directive(dir));
                    }
                }
            }
            MarkupElementInner::Authored {
                element,
                doc,
                frozen: false,
                ..
            }
            | MarkupElementInner::L2 {
                surface: Some(element),
                doc,
                frozen: false,
                ..
            }
            | MarkupElementInner::L2Carrier { element, doc, .. } => {
                for attr in &element.open.attrs {
                    if SurfaceDirective::parse(attr.name.text)
                        .is_some_and(|directive| directive.is_structural())
                    {
                        visitor(MarkupBinding::from_surface(attr, doc, None));
                    }
                }
            }
            MarkupElementInner::Authored { .. } | MarkupElementInner::L2 { .. } => {}
        }
    }

    pub(in crate::markup) fn walk_l2_items(&self, visitor: &mut impl FnMut(L2Item<'a>)) {
        match self.inner {
            MarkupElementInner::L2 {
                opening: Some(opening),
                ..
            } => {
                for &item in opening.items {
                    visitor(item);
                }
            }
            MarkupElementInner::L2 {
                op, doc, surface, ..
            } => {
                walk_items(doc, op.attributes(), op.bindings(), surface, visitor);
            }
            MarkupElementInner::L2Carrier { element, doc, .. } => {
                walk_items(doc, &[], &[], Some(element), visitor);
            }
            MarkupElementInner::Authored { .. } | MarkupElementInner::Relief(_) => {}
        }
    }
}
