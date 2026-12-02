//! The native carrier retains collisions that the legacy wire intentionally loses.

use super::{RegionCapture, SemanticRegionLowering};
use vize_l0::{Allocator, Box, Span, Vec as ArenaVec, key::ArtifactKey};
use vize_l2::{
    artifact::Builder,
    dump::SemanticPage,
    expr::{ExprRef, JsExpr},
    op::{BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName, Op, Region},
};

#[test]
fn real_native_region_capture_matches_an_explicit_framework_slot_factory() {
    let arena = Allocator::default();
    let source = "<component :is=\"Chosen\"/>";
    let owner = Span::new(0, u32::try_from(source.len()).unwrap());
    let value_start = u32::try_from(source.find("Chosen").unwrap()).unwrap();
    let value = ExprRef::Js(
        JsExpr::parse_in(&arena, "Chosen", Span::new(value_start, value_start + 6)).unwrap(),
    );
    let name_start = u32::try_from(source.find("is").unwrap()).unwrap();
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_framework_binding(0, ArenaVec::new_in(&&arena), owner, |region, _| {
            region
                .bind(
                    "is",
                    Span::new(name_start, name_start + 2),
                    value,
                    Span::new(name_start - 1, value_start + 7),
                )
                .unwrap();
        })
        .unwrap();
    let expected = builder.finish().unwrap();
    let config = crate::artifact::StageConfig::default();
    let actual = super::region::lower_semantic_region(
        source,
        &super::RegionSyntax {
            start: 0,
            text: source.into(),
        },
        vize_l1_to_l2::LegacyCaps::for_version(config.vue_version),
    )
    .unwrap();
    assert_eq!(actual.page, SemanticPage::of(&expected.root().ops));
    assert!(actual.surface.is_empty());
    assert!(actual.semantic.is_empty());
}

fn capture(arena: &Allocator, direct: bool, start: u32) -> SemanticRegionLowering {
    let span = Span::new(start, start + 6);
    let value = ExprRef::Js(JsExpr::parse_in(arena, "Chosen", span).unwrap());
    let (callee, bindings) = if direct {
        (
            ComponentCallee::DirectValue(
                Box::new_in(
                    CalleeValue {
                        expression: value,
                        span,
                    },
                    &arena,
                ),
                vize_l2::op::ComponentChildren::Slots,
            ),
            ArenaVec::new_in(&arena),
        )
    } else {
        (
            ComponentCallee::Asset("component"),
            ArenaVec::from_iter_in(
                [BindingOp::Bind(Box::new_in(
                    BindOp {
                        name: Some(DynamicName::Static("is")),
                        modifiers: ArenaVec::new_in(&arena),
                        value: Some(value),
                        span,
                    },
                    &arena,
                ))],
                &arena,
            ),
        )
    };
    let op = Op::Component(Box::new_in(
        ComponentOp {
            callee,
            attributes: ArenaVec::new_in(&arena),
            bindings,
            children: Region {
                ops: ArenaVec::new_in(&arena),
            },
            span,
        },
        &arena,
    ));
    SemanticRegionLowering {
        page: SemanticPage::of(&[op]),
        surface: Vec::new(),
        semantic: Vec::new(),
    }
}

#[test]
fn actual_native_assembly_keeps_equal_wire_callee_roles_distinct_after_movement() {
    let arena = Allocator::default();
    let direct = capture(&arena, true, 10);
    let asset = capture(&arena, false, 10);
    assert_eq!(direct.page.transport(), asset.page.transport());
    let a = SemanticRegionLowering::assemble([&direct].into_iter());
    let b = SemanticRegionLowering::assemble([&asset].into_iter());
    assert_eq!(a.folio, b.folio);
    assert_ne!(a.key, b.key);
    let moved_direct = direct.shifted(10, 30).unwrap();
    let moved_asset = asset.shifted(10, 30).unwrap();
    assert_eq!(moved_direct, capture(&arena, true, 30));
    assert_eq!(moved_asset, capture(&arena, false, 30));
    let a = SemanticRegionLowering::assemble([&moved_direct].into_iter());
    let b = SemanticRegionLowering::assemble([&moved_asset].into_iter());
    assert_eq!(a.folio, b.folio);
    assert_ne!(a.key, b.key);
    assert_eq!(
        ArtifactKey::of(&direct.page, 10),
        ArtifactKey::of(&moved_direct.page, 30)
    );
    assert_eq!(direct, capture(&arena, true, 10));
}

#[test]
fn native_assembly_retains_role_order_and_shift_range_failures() {
    let arena = Allocator::default();
    let direct = capture(&arena, true, 10);
    let asset = capture(&arena, false, 10);
    let forward = SemanticRegionLowering::assemble([&direct, &asset].into_iter());
    let reverse = SemanticRegionLowering::assemble([&asset, &direct].into_iter());
    assert_eq!(forward.folio, reverse.folio);
    assert_ne!(forward.key, reverse.key);
    assert!(direct.shifted(10, u32::MAX).is_none());
    assert!(direct.shifted(11, 0).is_none());
}
