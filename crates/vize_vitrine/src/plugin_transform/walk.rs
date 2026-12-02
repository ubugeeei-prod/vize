//! Page-order numbering includes attached bindings, exactly as L2 lowering.
use super::schema::{Attribute as WireAttribute, Node};
use vize_l2::op::{Attribute, Namespace, Op, Region};

#[cfg(test)]
mod slot_probe_tests;

pub(super) fn visit<'a>(
    region: &mut Region<'a>,
    next: &mut u32,
    visitor: &mut impl FnMut(u32, &mut Op<'a>),
) {
    vize_l0::ensure_sufficient_stack(|| visit_guarded(region, next, visitor));
}

fn visit_guarded<'a>(
    region: &mut Region<'a>,
    next: &mut u32,
    visitor: &mut impl FnMut(u32, &mut Op<'a>),
) {
    for op in region.ops.iter_mut() {
        let id = *next;
        *next += 1;
        visitor(id, op);
        match op {
            Op::Element(owner) => {
                *next += owner.bindings.len() as u32;
                visit(&mut owner.children, next, visitor);
            }
            Op::Component(owner) => {
                *next += owner.callee.attached_count() as u32;
                *next += owner.bindings.len() as u32;
                visit(&mut owner.children, next, visitor);
            }
            Op::Slot(owner) => {
                *next += owner.bindings.len() as u32;
                visit(&mut owner.fallback, next, visitor);
            }
            Op::If(owner) => {
                for branch in owner.branches.iter_mut() {
                    visit(&mut branch.region, next, visitor);
                }
            }
            Op::And(owner) => visit(&mut owner.region, next, visitor),
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                for region in &mut host.regions {
                    visit(&mut region.region, next, visitor);
                }
            }
            Op::For(owner) => owner
                .regions_mut()
                .for_each(|region| visit(region, next, visitor)),
            Op::OriginalFor(owner) => visit(&mut owner.region, next, visitor),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}

pub(super) fn nodes(region: &mut Region<'_>) -> Vec<Node> {
    let mut nodes = Vec::new();
    visit(region, &mut 0, &mut |id, op| {
        if let Op::Element(owner) = op {
            let namespace = match owner.namespace {
                Namespace::Html => "html",
                Namespace::Svg => "svg",
                Namespace::MathMl => "mathml",
            };
            nodes.push(Node {
                id,
                kind: "ui.element",
                tag: owner.tag.to_owned(),
                namespace,
                attrs: owner.attributes.iter().map(attribute).collect(),
            });
        }
    });
    nodes
}

fn attribute(attr: &Attribute<'_>) -> WireAttribute {
    WireAttribute {
        name: attr.name.to_owned(),
        value: attr.value.map(|value| {
            vize_l4::targets::dom::artifact::decode_html_attribute_entities(value).to_string()
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::nodes;
    use vize_l0::Allocator;

    #[test]
    fn host_empty_elements_keep_their_canonical_transform_ids() {
        let source = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
        ));
        let allocator = Allocator::new();
        let module = vize_l1::markup::tsrx::parse(&allocator, source);
        let lowered = vize_l2::lang::tsrx::lower(&allocator, &module).unwrap();
        let mut parts = lowered
            .into_regions()
            .remove(0)
            .into_artifact()
            .into_parts();
        let actual = nodes(&mut parts.root);
        assert_eq!(
            actual
                .iter()
                .map(|node| (node.id, node.tag.as_str()))
                .collect::<std::vec::Vec<_>>(),
            [
                (0, "main"),
                (2, "p"),
                (4, "section"),
                (6, "svg"),
                (7, "title"),
                (9, "circle"),
                (12, "p"),
                (14, "aside")
            ]
        );
    }

    #[test]
    fn lazy_region_elements_keep_original_page_ids_after_the_dynamic_host() {
        use vize_l0::{Span, Vec};
        use vize_l2::{
            artifact::Builder,
            expr::{ExprRef, JsExpr},
            op::Namespace,
        };
        let arena = Allocator::default();
        let source = "f(<a/>, <b/>)";
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                for (tag, span) in [("a", Span::new(2, 6)), ("b", Span::new(8, 12))] {
                    regions
                        .region(span, |children, _| {
                            children
                                .element(
                                    tag,
                                    Namespace::Html,
                                    Vec::new_in(&&arena),
                                    span,
                                    |_, _| {},
                                )
                                .unwrap();
                        })
                        .unwrap();
                }
            })
            .unwrap();
        let mut parts = builder.finish().unwrap().into_parts();
        let actual = nodes(&mut parts.root);
        assert_eq!(
            actual
                .iter()
                .map(|node| (node.id, node.tag.as_str()))
                .collect::<std::vec::Vec<_>>(),
            [(1, "a"), (2, "b")]
        );
    }
}
