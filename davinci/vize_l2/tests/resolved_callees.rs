//! Explicit resolved/runtime roles retain raw transport without losing policy.

use vize_l0::{
    Allocator, Span, Vec,
    dump::{Dump, Mode},
    key::ArtifactKey,
};
use vize_l2::{
    artifact::{Builder, L2Template, validate_current},
    dump::{Page, SemanticPage},
    expr::{ExprRef, JsExpr},
    op::{
        CalleeValue, ComponentCallee, ComponentChildren, ComponentOp, ComponentRuntimeValue,
        Namespace,
    },
    walk::{NodeEvent, NodeRef, PageWalk},
};

fn whole(source: &str) -> Span {
    Span::new(0, u32::try_from(source.len()).unwrap())
}

fn at(source: &str, text: &str) -> Span {
    let start = u32::try_from(source.find(text).unwrap()).unwrap();
    Span::new(start, start + u32::try_from(text.len()).unwrap())
}

fn capture<'a>(arena: &'a Allocator, callee: ComponentCallee<'a>) -> L2Template<'a> {
    let mut builder = Builder::new(arena, "Fragment").unwrap();
    builder
        .component_callee(callee, Vec::new_in(&arena), Span::new(0, 8), |_, _| {})
        .unwrap();
    builder.finish().unwrap()
}

#[test]
fn ordinary_role_values_have_no_owned_allocation_or_expression_attachment() {
    #[cfg(target_pointer_width = "64")]
    {
        assert_eq!(core::mem::size_of::<ComponentCallee<'_>>(), 24);
        assert_eq!(core::mem::size_of::<ComponentOp<'_>>(), 104);
        assert_eq!(core::mem::size_of::<CalleeValue<'_>>(), 24);
    }
    assert!(!core::mem::needs_drop::<ComponentCallee<'_>>());
    let arena = Allocator::default();
    let before = arena.allocated_bytes();
    let values = [
        (
            ComponentCallee::Asset("Fragment"),
            None,
            Some("Fragment"),
            None,
        ),
        (
            ComponentCallee::ResolvedAssetSlots("Fragment"),
            Some(ComponentChildren::Slots),
            Some("Fragment"),
            None,
        ),
        (
            ComponentCallee::ResolvedAssetArray("Fragment"),
            Some(ComponentChildren::Array),
            Some("Fragment"),
            None,
        ),
        (
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Slots,
            ),
            Some(ComponentChildren::Slots),
            None,
            Some(ComponentRuntimeValue::Fragment),
        ),
        (
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array,
            ),
            Some(ComponentChildren::Array),
            None,
            Some(ComponentRuntimeValue::Fragment),
        ),
    ];
    for (value, children, asset, runtime) in values {
        assert_eq!(value.children_policy(), children);
        assert_eq!(value.asset_name(), asset);
        assert_eq!(value.runtime_value(), runtime);
        assert_eq!(value.direct_children_policy(), None);
        assert!(value.direct_value().is_none());
        assert_eq!(value.attached_count(), 0);
    }
    assert_eq!(arena.allocated_bytes(), before);
}

#[test]
fn all_explicit_roles_have_distinct_semantic_keys_and_one_legacy_wire_shape() {
    const LEGACY: &str = "\
[l2-dump-v2]
ops=1

[l2-dump-v2.ops]
ui.component Fragment @0:8

";
    let arena = Allocator::default();
    let pages = [
        ComponentCallee::Asset("Fragment"),
        ComponentCallee::ResolvedAssetSlots("Fragment"),
        ComponentCallee::ResolvedAssetArray("Fragment"),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Slots),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Array),
    ]
    .map(|callee| {
        let tree = capture(&arena, callee);
        assert_eq!(tree.node_count(), 1);
        assert_eq!(validate_current(tree.parts()).unwrap(), 1);
        let view = tree
            .callee_root()
            .root()
            .ops()
            .next()
            .unwrap()
            .component()
            .unwrap();
        assert!(view.attribute().unwrap().is_none());
        assert!(view.binding().unwrap().is_none());
        assert!(view.direct_value().is_none());
        assert_eq!(view.callee().legacy_transport_name(), "Fragment");
        let page = SemanticPage::of(&tree.root().ops);
        assert_eq!(
            page.transport().print_to_string(Mode::Full).as_str(),
            LEGACY
        );
        assert_eq!(&Page::parse(LEGACY).unwrap(), page.transport());
        page
    });
    for (index, page) in pages.iter().enumerate() {
        for other in pages.iter().skip(index + 1) {
            assert_eq!(page.transport(), other.transport());
            assert_ne!(ArtifactKey::of(page, 0), ArtifactKey::of(other, 0));
        }
    }
    let forward = SemanticPage::assemble(pages.iter());
    let reverse = SemanticPage::assemble(pages.iter().rev());
    assert_eq!(forward.transport(), reverse.transport());
    assert_ne!(ArtifactKey::of(&forward, 0), ArtifactKey::of(&reverse, 0));
    let moved = forward.shifted(0, 123).unwrap();
    assert_eq!(ArtifactKey::of(&forward, 0), ArtifactKey::of(&moved, 123));
}

#[test]
fn resolved_asset_names_remain_exact_legacy_bytes() {
    let arena = Allocator::default();
    for name in ["KeepAlive", "_Fragment27", "Fragment0", "SomeComponent"] {
        let plain = capture(&arena, ComponentCallee::Asset(name));
        for explicit in [
            ComponentCallee::ResolvedAssetSlots(name),
            ComponentCallee::ResolvedAssetArray(name),
        ] {
            let explicit = capture(&arena, explicit);
            assert_eq!(Page::of(&plain.root().ops), Page::of(&explicit.root().ops));
            assert_eq!(explicit.node_count(), 1);
        }
    }
}

mod analysis;
