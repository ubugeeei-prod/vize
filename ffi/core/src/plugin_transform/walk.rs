//! Page-order numbering includes attached bindings, exactly as L2 lowering.
use super::schema::{Attribute as WireAttribute, Node};
use vize_ir_l2::op::{Attribute, Namespace, Op, Region};

pub(super) fn visit<'a>(
    region: &mut Region<'a>,
    next: &mut u32,
    visitor: &mut impl FnMut(u32, &mut Op<'a>),
) {
    vize_shared_lib::ensure_sufficient_stack(|| visit_guarded(region, next, visitor));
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
            Op::For(owner) => owner
                .regions_mut()
                .for_each(|region| visit(region, next, visitor)),
            Op::OriginalFor(owner) => visit(&mut owner.region, next, visitor),
            Op::Text(_) | Op::Interpolation(_) | Op::ChildValue(_) | Op::Comment(_) => {}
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
            vize_compiler_emitter::targets::dom::artifact::decode_html_attribute_entities(value)
                .to_string()
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::nodes;
    use vize_shared_lib::Allocator;

    #[test]
    fn host_empty_elements_keep_their_canonical_transform_ids() {
        let source = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
        ));
        let allocator = Allocator::new();
        let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
        let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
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
}
