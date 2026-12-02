//! Explicit probe uses preserve historical bytes and distinct semantic identity.

use vize_l0::{Allocator, Box, Span, Vec, key::ArtifactKey};
use vize_l2::{
    artifact::{Builder, L2Template},
    dump::{Page, SemanticPage},
    expr::{ExprRef, JsExpr},
    op::{
        CalleeValue, ComponentCallee, ComponentChildren, ComponentOp, InterpolationOp, Op,
        RenderExprOp,
    },
    walk::{NodeEvent, PageWalk},
};

fn at(source: &str, text: &str) -> Span {
    let start = u32::try_from(source.find(text).unwrap()).unwrap();
    Span::new(start, start + u32::try_from(text.len()).unwrap())
}

#[test]
fn compact_call_policy_moves_the_same_attachment_without_allocating() {
    #[cfg(target_pointer_width = "64")]
    {
        assert_eq!(core::mem::size_of::<ComponentCallee<'_>>(), 24);
        assert_eq!(core::mem::size_of::<ComponentOp<'_>>(), 104);
        assert_eq!(core::mem::size_of::<CalleeValue<'_>>(), 24);
        assert_eq!(core::mem::size_of::<InterpolationOp<'_>>(), 32);
        assert_eq!(core::mem::size_of::<RenderExprOp<'_>>(), 48);
        assert_eq!(core::mem::size_of::<Op<'_>>(), 16);
    }
    let arena = Allocator::default();
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "Chosen", Span::new(0, 6)).unwrap());
    let boxed = Box::new_in(
        CalleeValue {
            expression: value,
            span: value.span(),
        },
        &&arena,
    );
    let original = core::ptr::from_ref(boxed.as_ref());
    let before = arena.allocated_bytes();
    let callee = ComponentCallee::DirectValue(boxed, ComponentChildren::Slots);
    assert_eq!(
        callee.direct_children_policy(),
        Some(ComponentChildren::Slots)
    );
    let ComponentCallee::DirectValue(boxed, _) = callee else {
        panic!("direct")
    };
    let callee = ComponentCallee::DirectValue(boxed, ComponentChildren::Array);
    assert_eq!(
        callee.direct_children_policy(),
        Some(ComponentChildren::Array)
    );
    assert_eq!(
        core::ptr::from_ref(callee.direct_value().unwrap()),
        original
    );
    assert_eq!(arena.allocated_bytes(), before);
}

#[test]
fn scalar_factories_have_equal_raw_pages_and_distinct_ordered_use_identity() {
    let arena = Allocator::default();
    let source = "value";
    let span = Span::new(0, 5);
    let value = ExprRef::Js(JsExpr::parse_in(&arena, source, span).unwrap());
    let capture = |kind| {
        let mut builder = Builder::new(&arena, source).unwrap();
        match kind {
            0 => builder.child_value(value, span).unwrap(),
            1 => builder.slot_probe_late(value, span).unwrap(),
            2 => builder.slot_probe_once(value, span).unwrap(),
            _ => panic!("fixture kind"),
        };
        builder.finish().unwrap()
    };
    let child = capture(0);
    let late = capture(1);
    let once = capture(2);
    for tree in [&child, &late, &once] {
        assert_eq!(tree.node_count(), 1);
        assert_eq!(Page::of(&tree.root().ops), Page::of(&child.root().ops));
        assert_eq!(Page::of(&tree.root().ops).op_count(), 1);
    }
    assert!(matches!(
        late.root().ops.first(),
        Some(Op::SlotProbeLate(_))
    ));
    assert!(matches!(
        once.root().ops.first(),
        Some(Op::SlotProbeOnce(_))
    ));
    let pages = [
        SemanticPage::of(&child.root().ops),
        SemanticPage::of(&late.root().ops),
        SemanticPage::of(&once.root().ops),
    ];
    for (i, page) in pages.iter().enumerate() {
        for other in pages.iter().skip(i + 1) {
            assert_ne!(ArtifactKey::of(page, 0), ArtifactKey::of(other, 0));
        }
    }
    let forward = SemanticPage::assemble(pages.iter());
    let reverse = SemanticPage::assemble(pages.iter().rev());
    assert_eq!(forward.transport(), reverse.transport());
    assert_ne!(ArtifactKey::of(&forward, 0), ArtifactKey::of(&reverse, 0));
    let moved = forward.shifted(0, 100).unwrap();
    assert_eq!(ArtifactKey::of(&forward, 0), ArtifactKey::of(&moved, 100));
}

#[test]
fn direct_child_policy_is_in_semantic_identity_without_a_second_operand() {
    let arena = Allocator::default();
    let source = "Chosen";
    let value = ExprRef::Js(JsExpr::parse_in(&arena, source, Span::new(0, 6)).unwrap());
    let capture = |children| {
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .component_callee(
                ComponentCallee::DirectValue(
                    Box::new_in(
                        CalleeValue {
                            expression: value,
                            span: value.span(),
                        },
                        &&arena,
                    ),
                    children,
                ),
                Vec::new_in(&&arena),
                value.span(),
                |_, _| {},
            )
            .unwrap();
        builder.finish().unwrap()
    };
    let slots = capture(ComponentChildren::Slots);
    let array = capture(ComponentChildren::Array);
    let mut expressions = 0;
    array
        .visit_events(&mut |event| {
            if let NodeEvent::Enter { node, .. } = event {
                node.for_each_expression(&mut |_| expressions += 1);
            }
        })
        .unwrap();
    assert_eq!(expressions, 1);
    assert_eq!(array.node_count(), 2);
    let a = SemanticPage::of(&slots.root().ops);
    let b = SemanticPage::of(&array.root().ops);
    assert_eq!(a.transport(), b.transport());
    assert_ne!(ArtifactKey::of(&a, 0), ArtifactKey::of(&b, 0));
}

mod host;
