//! Binding-op reads for the L2 facade: one normalized view over every
//! attached L2 op, plus the authored L1 attributes L2 consumed or dropped.

use super::L2Markup;
use super::bound::L2Bound;
use super::surface::{SurfaceDirective, attr_span, attr_value};
use crate::markup::{MarkupBinding, MarkupBindingKind, MarkupElementKind};
use vize_ir_l2::op::{Attribute, BindingOp};
use vize_shared_lib::{SmallVec, Span};

/// Directive-name boundaries are case-sensitive; arguments/modifiers stay pre.
pub(in crate::markup) fn is_v_pre(attr: &vize_ir_l1::markup::Attribute<'_>) -> bool {
    attr.name
        .text
        .strip_prefix("v-pre")
        .is_some_and(|tail| tail.is_empty() || tail.starts_with(':') || tail.starts_with('.'))
}

/// A missing opening pre distinguishes this boundary from an inherited raw
/// attribute. The retained parser drops all semantic pre spellings here.
pub(in crate::markup) fn opens_v_pre(
    doc: &L2Markup<'_>,
    element: &vize_ir_l1::markup::Element<'_>,
    attributes: &[Attribute<'_>],
) -> bool {
    element
        .open
        .attrs
        .iter()
        .find(|attr| is_v_pre(attr))
        .is_some_and(|attr| {
            let span = attr_span(doc.source, attr);
            !attributes.iter().any(|kept| kept.span == span)
        })
}

/// One authored item on an L2 element's opening tag, in authored order.
#[derive(Clone, Copy)]
pub(in crate::markup) enum L2Item<'a> {
    /// A static attribute L2 kept.
    Attribute {
        attribute: &'a Attribute<'a>,
        doc: &'a L2Markup<'a>,
    },
    /// An attached binding op L2 kept, with its authored attribute.
    Binding(L2Bound<'a>),
    /// An authored attribute L2 consumed or dropped (a `<slot>` outlet's
    /// `name`, a `v-if` carrier's static `key`, an ill-formed directive, …),
    /// read back off L1. Structural directives never appear: the facade
    /// consumes them into scopes.
    Surface {
        attr: &'a vize_ir_l1::markup::Attribute<'a>,
        doc: &'a L2Markup<'a>,
    },
}

impl<'a> L2Item<'a> {
    pub(in crate::markup) fn span(self) -> Span {
        match self {
            Self::Attribute { attribute, .. } => attribute.span,
            Self::Binding(binding) => binding.span(),
            Self::Surface { attr, doc } => attr_span(doc.source, attr),
        }
    }

    /// Whether the item is a directive spelling rather than a static attribute.
    pub(in crate::markup) fn is_directive(self) -> bool {
        match self {
            Self::Attribute { .. } => false,
            Self::Binding(_) => true,
            Self::Surface { attr, .. } => SurfaceDirective::parse(attr.name.text).is_some(),
        }
    }
}

/// What every rule reads off one element's opening tag, matched once.
pub(in crate::markup) struct OpeningTag<'a> {
    pub(in crate::markup) items: &'a [L2Item<'a>],
    pub(in crate::markup) kind: MarkupElementKind,
    /// Whether an item is an event handler.
    pub(in crate::markup) has_handlers: bool,
    /// The [`name_bit`] of every name a rule can look an item up by.
    names: u64,
}

impl OpeningTag<'_> {
    /// Whether an item can be named `name`, ignoring ASCII case.
    #[inline]
    pub(in crate::markup) fn may_name(&self, name: &str) -> bool {
        self.names & name_bit(name) != 0
    }
}

/// One of 64 classes of attribute names, the same for every ASCII case.
#[inline]
fn name_bit(name: &str) -> u64 {
    let bytes = name.as_bytes();
    let first = bytes.first().map_or(0, |byte| byte | 0x20);
    let last = bytes.last().map_or(0, |byte| byte | 0x20);
    let class = first.wrapping_mul(7) ^ last.wrapping_mul(13) ^ bytes.len() as u8;
    1 << (class & 63)
}

/// Run [`walk_items`] once per element and keep its items in the compile arena.
///
/// Every rule that reads an element's opening tag walks the same items, and
/// matching each authored attribute back to the op L2 kept for it is the walk's
/// cost. The element is matched once and each rule replays the result. `None`
/// without an arena (hand-built documents), where callers walk directly.
pub(in crate::markup) fn opening_tag<'a>(
    doc: &'a L2Markup<'a>,
    attributes: &'a [Attribute<'a>],
    bindings: &'a [BindingOp<'a>],
    surface: Option<&'a vize_ir_l1::markup::Element<'a>>,
    kind: MarkupElementKind,
) -> Option<&'a OpeningTag<'a>> {
    let allocator = doc.allocator?;
    let mut items = SmallVec::<[L2Item<'a>; 8]>::new();
    let mut names = 0;
    let mut has_handlers = false;
    walk_items(doc, attributes, bindings, surface, &mut |item| {
        let binding = MarkupBinding::from_l2_item(item);
        if let Some(name) = binding.arg_name() {
            names |= name_bit(name);
        }
        // A legacy `slot-scope` attribute is a binding op and an attribute.
        if let L2Item::Binding(L2Bound {
            surface: Some(attr),
            ..
        }) = item
        {
            names |= name_bit(attr.name.text);
        }
        has_handlers |= binding.kind() == MarkupBindingKind::On;
        items.push(item);
    });
    Some(allocator.as_oxc().alloc(OpeningTag {
        items: allocator.as_oxc().alloc_slice_copy(&items),
        kind,
        has_handlers,
        names,
    }))
}

/// Visit the authored items of an L2 element in authored order.
///
/// With an L1 surface the authored attribute list drives the order and every
/// L1 attribute resolves to the L2 attribute or binding carrying its exact
/// span, or — when L2 consumed or dropped it — to a [`L2Item::Surface`]. A
/// JSX projection has no surface tree and drops nothing (it refuses instead),
/// so its attributes and bindings are merged by span.
///
/// Share the authored-order reconstruction across rules; only the final
/// callback differs. Borrowing the callback does not allocate.
pub(in crate::markup) fn walk_items<'a>(
    doc: &'a L2Markup<'a>,
    attributes: &'a [Attribute<'a>],
    bindings: &'a [BindingOp<'a>],
    surface: Option<&'a vize_ir_l1::markup::Element<'a>>,
    visitor: &mut dyn FnMut(L2Item<'a>),
) {
    if let Some(element) = surface {
        let opening_v_pre = opens_v_pre(doc, element, attributes);
        for attr in &element.open.attrs {
            if opening_v_pre && is_v_pre(attr) {
                continue;
            }
            let span = attr_span(doc.source, attr);
            if let Some(attribute) = attributes.iter().find(|attribute| attribute.span == span) {
                visitor(L2Item::Attribute { attribute, doc });
            } else if let Some(op) = bindings.iter().find(|op| op_span(op) == span) {
                visitor(L2Item::Binding(L2Bound {
                    op,
                    surface: Some(attr),
                }));
            } else if !is_consumed_spelling(attr) {
                visitor(L2Item::Surface { attr, doc });
            }
        }
        return;
    }
    let (mut attributes, mut bindings) = (attributes, bindings);
    // Only merge while both streams have items. Draining the remaining stream
    // avoids repeating the other stream's exhausted cursor check for every
    // authored item and still gives static attributes priority for tied spans.
    while let (Some((attribute, attribute_tail)), Some((binding, binding_tail))) =
        (attributes.split_first(), bindings.split_first())
    {
        if attribute.span.start <= op_span(binding).start {
            visitor(L2Item::Attribute { attribute, doc });
            attributes = attribute_tail;
        } else {
            visitor(L2Item::Binding(L2Bound {
                op: binding,
                surface: None,
            }));
            bindings = binding_tail;
        }
    }
    for attribute in attributes {
        visitor(L2Item::Attribute { attribute, doc });
    }
    for binding in bindings {
        visitor(L2Item::Binding(L2Bound {
            op: binding,
            surface: None,
        }));
    }
}

/// Whether an authored attribute L2 left without an op is a spelling the
/// facade consumes rather than restores: a structural directive (it became a
/// scope), or the `v-pre` that opened a raw subtree (the parser drops it; a
/// nested `v-pre` inside the subtree is a frozen attribute L2 keeps).
pub(in crate::markup) fn is_consumed_spelling(attr: &vize_ir_l1::markup::Attribute<'_>) -> bool {
    is_v_pre(attr)
        || SurfaceDirective::parse(attr.name.text)
            .is_some_and(|directive| directive.is_structural())
}

pub(in crate::markup) fn op_span(binding: &BindingOp<'_>) -> Span {
    match binding {
        BindingOp::Bind(bind) => bind.span,
        BindingOp::On(on) => on.span,
        BindingOp::Model(model) => model.span,
        BindingOp::SlotContent(content) => content.span,
        BindingOp::SlotsObject(object) => object.span,
        BindingOp::VueDirective(directive) => directive.span,
        BindingOp::VueCssBind(bind) => bind.span,
        BindingOp::VueSync(sync) => sync.span,
        BindingOp::VueSlotScope(scope) => scope.span,
        BindingOp::VueOnce(once) => once.span,
        BindingOp::VueMemo(memo) => memo.span,
        BindingOp::VueShow(show) => show.span,
        BindingOp::VueHtml(html) => html.span,
        BindingOp::VueText(text) => text.span,
        BindingOp::VueCloak(cloak) => cloak.span,
    }
}

/// The normalized binding class for a directive name.
pub(in crate::markup) fn kind_of_directive(name: &str) -> MarkupBindingKind {
    match name {
        "bind" => MarkupBindingKind::Bind,
        "on" => MarkupBindingKind::On,
        "model" => MarkupBindingKind::Model,
        _ => MarkupBindingKind::Custom,
    }
}

/// The trimmed authored value of a surface directive, when non-blank.
///
/// A valueless `v-bind` with a static argument reads the parser's same-name
/// expansion (`:name` ⇒ `name`). L2 only consumes such a spelling where the
/// argument is a plain identifier (a `<slot :name>` outlet's name), so the
/// camelized form is the argument slice itself.
pub(in crate::markup) fn surface_expression<'a>(
    attr: &'a vize_ir_l1::markup::Attribute<'a>,
    directive: &SurfaceDirective<'a>,
) -> Option<&'a str> {
    match attr_value(attr) {
        Some(value) => Some(value.trim()).filter(|text| !text.is_empty()),
        None if directive.name == "bind" && directive.arg_static => directive
            .arg
            .filter(|arg| !arg.contains('-') && attr.eq.is_none()),
        None => None,
    }
}

#[cfg(test)]
mod tests {
    use super::{L2Item, walk_items};
    use crate::markup::LintL2Template;
    use vize_ir_l2::op::{Attribute, BindingOp, VueOnceOp};
    use vize_shared_lib::{Allocator, Box, Span};

    #[test]
    fn merging_preserves_authored_order_and_static_ties_with_either_tail() {
        type Case<'a> = (&'a [u32], &'a [u32], &'a [(bool, u32)]);
        let cases: &[Case<'_>] = &[
            (&[], &[], &[]),
            (&[1, 2, 3], &[], &[(false, 1), (false, 2), (false, 3)]),
            (&[], &[1, 2, 3], &[(true, 1), (true, 2), (true, 3)]),
            (
                &[1, 3, 5],
                &[2, 4],
                &[(false, 1), (true, 2), (false, 3), (true, 4), (false, 5)],
            ),
            (
                &[2, 4],
                &[1, 3, 5],
                &[(true, 1), (false, 2), (true, 3), (false, 4), (true, 5)],
            ),
            (
                &[1, 2],
                &[1, 2, 3],
                &[(false, 1), (true, 1), (false, 2), (true, 2), (true, 3)],
            ),
            (
                &[1, 2, 3],
                &[3],
                &[(false, 1), (false, 2), (false, 3), (true, 3)],
            ),
        ];
        let allocator = Allocator::new();
        let lowered = LintL2Template::lower(&allocator, "");
        let document = lowered.markup();
        for &(attribute_spans, binding_spans, expected) in cases {
            let attributes: std::vec::Vec<_> = attribute_spans
                .iter()
                .map(|&start| Attribute {
                    name: "authored",
                    value: None,
                    span: Span::new(start, start + 1),
                })
                .collect();
            let bindings: std::vec::Vec<_> = binding_spans
                .iter()
                .map(|&start| {
                    BindingOp::VueOnce(Box::new_in(
                        VueOnceOp {
                            span: Span::new(start, start + 1),
                        },
                        &&allocator,
                    ))
                })
                .collect();
            let mut observed = std::vec::Vec::new();
            walk_items(&document, &attributes, &bindings, None, &mut |item| {
                observed.push((matches!(item, L2Item::Binding(_)), item.span().start));
            });
            assert_eq!(
                observed, expected,
                "attributes={attribute_spans:?}, bindings={binding_spans:?}"
            );
        }
    }
}
