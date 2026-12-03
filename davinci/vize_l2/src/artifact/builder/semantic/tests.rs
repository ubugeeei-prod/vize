extern crate std;

use super::{CompleteTextTemplate, SemanticBuilder, StagedText, TextBuildError, TextField};
use crate::artifact::{L2Template, L2TemplateError};
use crate::attribute_text::{AttributeTextValue, ForeignAttribute};
use crate::op::{Attribute, Namespace, Op};
use vize_l0::{Allocator, Span, js_string::JsStringValue};

const SOURCE: &str = "<section data-value='&amp;'><Child /></section>";
const SPAN: Span = Span::new(0, 47);

fn identity<'a>(arena: &'a Allocator) -> CompleteTextTemplate<'a> {
    let mut builder = SemanticBuilder::new(arena, SOURCE).unwrap();
    let mut attributes = builder.attributes();
    attributes.text(
        "data-value",
        "&fjlig;",
        JsStringValue::Utf8("&fjlig;"),
        SPAN,
    );
    attributes.boolean("hidden", SPAN);
    builder
        .region()
        .element("section", Namespace::Html, attributes, SPAN, |region, _| {
            let attributes = region.attributes();
            region
                .component("Child", attributes, SPAN, |_, _| {})
                .unwrap();
        })
        .unwrap();
    builder.finish().unwrap()
}

#[test]
fn zero_change_identity_and_boolean_headers_require_the_actual_rooted_slots() {
    let arena = Allocator::new();
    let owner = identity(&arena);
    assert!(owner.changed.is_empty());
    let op = owner.view().region().ops().next().unwrap();
    assert!(op.projected_text().is_none());
    let slots = op
        .header()
        .unwrap()
        .attributes()
        .collect::<alloc::vec::Vec<_>>();
    let mut values = slots.iter().map(|slot| slot.value());
    assert_eq!(
        values.next(),
        Some(AttributeTextValue::Text(JsStringValue::Utf8("&fjlig;")))
    );
    assert_eq!(values.next(), Some(AttributeTextValue::Boolean));
    assert_eq!(values.next(), None);
    let child = op.children().unwrap().ops().next().unwrap();
    assert_eq!(child.header().unwrap().attributes().count(), 0);
    assert!(child.projected_text().is_none());
    assert_eq!(owner.template().node_count(), 2);
}

#[test]
fn foreign_equal_and_copied_attributes_cannot_read_identity_or_changed_text() {
    let arena = Allocator::new();
    let first = identity(&arena);
    let second = identity(&arena);
    let first_op = first.view().region().ops().next().unwrap();
    let second_op = second.view().region().ops().next().unwrap();
    let actual = first_op.header().unwrap().attributes().next().unwrap();
    let foreign = second_op.header().unwrap().attributes().next().unwrap();
    let raw = actual.attribute();
    let copied = Attribute {
        name: raw.name,
        value: raw.value,
        span: raw.span,
    };
    assert_eq!(actual.value_for(raw), Ok(actual.value()));
    assert_eq!(actual.value_for(foreign.attribute()), Err(ForeignAttribute));
    assert_eq!(actual.value_for(&copied), Err(ForeignAttribute));

    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    attrs.text("data-value", "&amp;", JsStringValue::Utf8("&"), SPAN);
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |_, _| {})
        .unwrap();
    let changed = builder.finish().unwrap();
    let changed_op = changed.view().region().ops().next().unwrap();
    let changed_slot = changed_op.header().unwrap().attributes().next().unwrap();
    assert_eq!(
        changed_slot.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&"))
    );
    assert_eq!(changed_slot.value_for(raw), Err(ForeignAttribute));
    assert_eq!(changed_slot.attribute().value, Some("&amp;"));
}

#[test]
fn final_slots_survive_prepared_vector_growth_nested_close_and_owner_move() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    let lone = arena.as_oxc().alloc_slice_copy(&[0xd800, 38, 0xdfff]);
    attrs.text(
        "data-value",
        "&#55296;&&#57343;",
        JsStringValue::Utf16(lone),
        SPAN,
    );
    for _ in 0..128 {
        attrs.boolean("data-padding", SPAN);
    }
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |region, _| {
            let mut attrs = region.attributes();
            attrs.text("title", "&amp;amp;", JsStringValue::Utf8("&amp;"), SPAN);
            region.component("Child", attrs, SPAN, |_, _| {}).unwrap();
        })
        .unwrap();
    let moved = alloc::boxed::Box::new(builder.finish().unwrap());
    let root = moved.view().region().ops().next().unwrap();
    let root_slot = root.header().unwrap().attributes().next().unwrap();
    assert_eq!(
        root_slot.value(),
        AttributeTextValue::Text(JsStringValue::Utf16(lone))
    );
    assert_eq!(root.header().unwrap().attributes().count(), 129);
    let child = root.children().unwrap().ops().next().unwrap();
    let child_slot = child.header().unwrap().attributes().next().unwrap();
    assert_eq!(
        child_slot.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&amp;"))
    );
    assert_eq!(
        root_slot.value_for(child_slot.attribute()),
        Err(ForeignAttribute)
    );
}

#[test]
fn raw_conversion_allows_mutation_but_returns_only_the_ordinary_artifact() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    attrs.text("data-value", "&amp;", JsStringValue::Utf8("&"), SPAN);
    attrs.boolean("hidden", SPAN);
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |_, _| {})
        .unwrap();
    let owner = builder.finish().unwrap();
    {
        let slot = owner
            .view()
            .region()
            .ops()
            .next()
            .unwrap()
            .header()
            .unwrap()
            .attributes()
            .next()
            .unwrap();
        assert_eq!(
            slot.value(),
            AttributeTextValue::Text(JsStringValue::Utf8("&"))
        );
    }
    let mut parts = owner.into_parts();
    let Some(Op::Element(element)) = parts.root.ops.first_mut() else {
        panic!("header")
    };
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
    element.attributes.remove(0);
    for _ in 0..128 {
        element.attributes.push(Attribute {
            name: "replaced",
            value: Some("&amp;"),
            span: SPAN,
        });
    }
    element.attributes.swap(0, 1);
    let ordinary = L2Template::try_new(parts).unwrap();
    let Some(Op::Element(element)) = ordinary.root().ops.first() else {
        panic!("header")
    };
    assert_eq!(element.attributes.len(), 129);
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
    // No CompleteTextTemplate constructor accepts this ordinary artifact.
}

#[test]
fn a_missing_staged_slot_permanently_poisoned_close_cannot_publish_identity() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    attrs.boolean("hidden", SPAN);
    // Deliberately violate a private staging invariant; public callers have no
    // vector or slot insertion API with which to manufacture this state.
    attrs.changed.push(StagedText {
        slot: usize::MAX,
        field: TextField::Value,
        value: JsStringValue::Utf8("bad"),
    });
    assert!(matches!(
        builder
            .region()
            .element("section", Namespace::Html, attrs, SPAN, |_, _| {}),
        Err(TextBuildError::MissingAttribute {
            slot: usize::MAX,
            ..
        })
    ));
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::MissingAttribute {
            slot: usize::MAX,
            ..
        }
    ));
    assert_eq!(rejected.parts.root.ops.len(), 1);
}

#[test]
fn semantic_identity_names_need_the_actual_slot_without_changed_rows() {
    let arena = Allocator::new();
    let owner = identity(&arena);
    let other = identity(&arena);
    assert!(owner.changed.is_empty());
    let op = owner.view().region().ops().next().unwrap();
    let mut slots = op.header().unwrap().attributes();
    let actual = slots.next().unwrap();
    assert_eq!(actual.name(), JsStringValue::Utf8("data-value"));
    assert_eq!(actual.name_for(actual.attribute()), Ok(actual.name()));
    assert_eq!(slots.next().unwrap().name(), JsStringValue::Utf8("hidden"));
    let foreign = other
        .view()
        .region()
        .ops()
        .next()
        .unwrap()
        .header()
        .unwrap()
        .attributes()
        .next()
        .unwrap();
    let copy = Attribute {
        name: actual.attribute().name,
        value: actual.attribute().value,
        span: actual.attribute().span,
    };
    assert_eq!(actual.name_for(foreign.attribute()), Err(ForeignAttribute));
    assert_eq!(actual.name_for(&copy), Err(ForeignAttribute));

    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    let hidden = [104, 105, 100, 100, 101, 110];
    attrs.boolean_named("hidden", JsStringValue::Utf16(&hidden), SPAN);
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |_, _| {})
        .unwrap();
    let equivalent = builder.finish().unwrap();
    assert!(equivalent.changed.is_empty());
    let slot = equivalent
        .view()
        .region()
        .ops()
        .next()
        .unwrap()
        .header()
        .unwrap()
        .attributes()
        .next()
        .unwrap();
    assert_eq!(slot.name(), JsStringValue::Utf16(&hidden));
    assert_eq!(slot.value(), AttributeTextValue::Boolean);
}

#[test]
fn semantic_name_and_value_roles_share_a_slot_without_aliasing_other_fields() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    let lone = arena.as_oxc().alloc_slice_copy(&[0xd800, 114, 101, 102]);
    attrs.text_named(
        "class",
        JsStringValue::Utf8("key"),
        "&amp;",
        JsStringValue::Utf8("&"),
        SPAN,
    );
    attrs.boolean_named("ref", JsStringValue::Utf16(lone), SPAN);
    attrs.text("class", "&amp;", JsStringValue::Utf8("&amp;"), SPAN);
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |_, _| {})
        .unwrap();
    let owner = builder.finish().unwrap();
    assert_eq!(owner.changed.len(), 3);
    let op = owner.view().region().ops().next().unwrap();
    let mut slots = op.header().unwrap().attributes();
    let key = slots.next().unwrap();
    assert_eq!(key.name(), JsStringValue::Utf8("key"));
    assert_eq!(key.attribute().name, "class");
    assert_eq!(
        key.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&"))
    );
    assert_eq!(key.attribute().value, Some("&amp;"));
    let reference = slots.next().unwrap();
    assert_eq!(reference.name(), JsStringValue::Utf16(lone));
    assert_ne!(reference.name(), JsStringValue::Utf8("ref"));
    assert_eq!(reference.value(), AttributeTextValue::Boolean);
    let identity = slots.next().unwrap();
    assert_eq!(identity.name(), JsStringValue::Utf8("class"));
    assert_eq!(
        identity.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&amp;"))
    );
    assert_eq!(key.name_for(identity.attribute()), Err(ForeignAttribute));
    assert_eq!(reference.value_for(key.attribute()), Err(ForeignAttribute));
    assert!(op.projected_text().is_none());
}

#[test]
fn semantic_name_rows_bind_after_vector_growth_and_survive_nested_owner_moves() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    let lone = arena.as_oxc().alloc_slice_copy(&[107, 101, 121, 0xdfff]);
    attrs.text_named(
        "raw-key",
        JsStringValue::Utf16(lone),
        "&amp;",
        JsStringValue::Utf8("&"),
        SPAN,
    );
    for _ in 0..128 {
        attrs.boolean("padding", SPAN);
    }
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |region, _| {
            let mut child_attrs = region.attributes();
            child_attrs.boolean_named("raw-child", JsStringValue::Utf8("key"), SPAN);
            region
                .component("Child", child_attrs, SPAN, |_, _| {})
                .unwrap();
        })
        .unwrap();
    let moved = alloc::boxed::Box::new(builder.finish().unwrap());
    let root = moved.view().region().ops().next().unwrap();
    let slot = root.header().unwrap().attributes().next().unwrap();
    assert_eq!(slot.name(), JsStringValue::Utf16(lone));
    assert_eq!(
        slot.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&"))
    );
    assert_eq!(root.header().unwrap().attributes().count(), 129);
    let child = root.children().unwrap().ops().next().unwrap();
    let child_slot = child.header().unwrap().attributes().next().unwrap();
    assert_eq!(child_slot.name(), JsStringValue::Utf8("key"));
    assert_eq!(slot.name_for(child_slot.attribute()), Err(ForeignAttribute));
    assert_eq!(child_slot.name_for(slot.attribute()), Err(ForeignAttribute));
}

#[test]
fn raw_conversion_drops_changed_name_and_value_rows_without_rewriting_raw_storage() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    attrs.text_named(
        "raw-class",
        JsStringValue::Utf8("class"),
        "&amp;",
        JsStringValue::Utf8("&"),
        SPAN,
    );
    builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |_, _| {})
        .unwrap();
    let complete = builder.finish().unwrap();
    {
        let op = complete.view().region().ops().next().unwrap();
        let slot = op.header().unwrap().attributes().next().unwrap();
        assert_eq!(slot.name(), JsStringValue::Utf8("class"));
        assert_eq!(
            slot.value(),
            AttributeTextValue::Text(JsStringValue::Utf8("&"))
        );
    }
    let mut parts = complete.into_parts();
    let Some(Op::Element(element)) = parts.root.ops.first_mut() else {
        panic!("header")
    };
    assert_eq!(element.attributes.first().unwrap().name, "raw-class");
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
    element.attributes.clear();
    element.attributes.push(Attribute {
        name: "raw-class",
        value: Some("&amp;"),
        span: SPAN,
    });
    let ordinary = L2Template::try_new(parts).unwrap();
    let Some(Op::Element(element)) = ordinary.root().ops.first() else {
        panic!("header")
    };
    assert_eq!(element.attributes.first().unwrap().name, "raw-class");
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
}

#[test]
fn ignored_invalid_producer_results_permanently_block_the_semantic_finish() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, "é").unwrap();
    let mut attrs = builder.attributes();
    attrs.boolean("hidden", Span::new(1, 2));
    assert!(matches!(
        builder
            .region()
            .element("x", Namespace::Html, attrs, Span::new(0, 2), |_, _| {}),
        Err(TextBuildError::Tree(L2TemplateError::InvalidSpan { .. }))
    ));
    builder.region().text("é", Span::new(0, 2)).unwrap();
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::Tree(L2TemplateError::InvalidSpan { .. })
    ));
    assert_eq!(rejected.parts.root.ops.len(), 1);
}

#[test]
fn caught_nested_unwind_cannot_certify_an_unclosed_identity_header() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let attrs = builder.attributes();
    let result = builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |region, _| {
            let mut attrs = region.attributes();
            attrs.text("title", "plain", JsStringValue::Utf8("plain"), SPAN);
            let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let _ = region.component("Child", attrs, SPAN, |_, _| panic!("interrupted"));
            }));
            assert!(failed.is_err());
        });
    assert!(matches!(
        result,
        Err(TextBuildError::Tree(
            L2TemplateError::UnfinishedOwner { .. }
        ))
    ));
    assert!(matches!(
        builder.finish().unwrap_err().error,
        TextBuildError::Tree(L2TemplateError::UnfinishedOwner { .. })
    ));
}

#[test]
fn an_ignored_nested_error_blocks_publication_even_when_the_outer_close_succeeds() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let attrs = builder.attributes();
    let outer = builder
        .region()
        .element("section", Namespace::Html, attrs, SPAN, |region, _| {
            let mut attrs = region.attributes();
            attrs.boolean("hidden", Span::new(0, u32::MAX));
            let _ = region.component("Child", attrs, SPAN, |_, _| {});
            region.text("kept", SPAN).unwrap();
        });
    assert!(
        outer.is_ok(),
        "the outer owner really completed its normal close"
    );
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::Tree(L2TemplateError::InvalidSpan { .. })
    ));
    let Some(Op::Element(outer)) = rejected.parts.root.ops.first() else {
        panic!("retained outer")
    };
    assert!(matches!(outer.children.ops.first(), Some(Op::Text(_))));
}

#[test]
fn an_outer_unwind_after_a_changed_child_close_cannot_publish_retained_rows() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let attrs = builder.attributes();
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = builder
            .region()
            .element("section", Namespace::Html, attrs, SPAN, |region, _| {
                let mut attrs = region.attributes();
                attrs.text("title", "&amp;", JsStringValue::Utf8("&"), SPAN);
                region.component("Child", attrs, SPAN, |_, _| {}).unwrap();
                panic!("interrupted outer after completed changed child");
            });
    }));
    assert!(failed.is_err());
    builder.region().text("later", SPAN).unwrap();
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::Tree(L2TemplateError::UnfinishedOwner { .. })
    ));
    let Some(Op::Element(outer)) = rejected.parts.root.ops.first() else {
        panic!("retained outer")
    };
    let Some(Op::Component(child)) = outer.children.ops.first() else {
        panic!("retained changed child")
    };
    assert_eq!(child.attributes.first().unwrap().value, Some("&amp;"));
    assert!(matches!(outer.children.ops.last(), Some(Op::Text(_))));
}

#[test]
fn an_empty_complete_root_cannot_mint_a_phantom_header_or_projected_value() {
    let arena = Allocator::new();
    let owner = SemanticBuilder::new(&arena, "").unwrap().finish().unwrap();
    assert_eq!(owner.view().region().ops().count(), 0);
    assert_eq!(owner.template().node_count(), 0);
}

#[test]
fn scoped_observations_receive_the_actual_nested_closed_allocations_in_order() {
    use core::cell::Cell;

    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let attrs = builder.attributes();
    let child_address = Cell::new(0);
    let parent_address = Cell::new(0);
    let observations = Cell::new(0);
    let lone = arena.as_oxc().alloc_slice_copy(&[0xd800, 38, 0xdfff]);
    builder
        .region()
        .element_observed(
            "section",
            Namespace::Html,
            attrs,
            SPAN,
            |region, _| {
                let mut attrs = region.attributes();
                attrs.text("title", "raw", JsStringValue::Utf16(lone), SPAN);
                region
                    .component_observed(
                        "Child",
                        attrs,
                        SPAN,
                        |_, _| {},
                        |closed| {
                            assert!(closed.element().is_none());
                            let component = closed.component().unwrap();
                            assert_eq!(component.attributes.first().unwrap().value, Some("raw"));
                            assert_eq!(observations.get(), 0);
                            observations.set(1);
                            child_address.set(core::ptr::from_ref(component).addr());
                        },
                    )
                    .unwrap();
            },
            |closed| {
                assert!(closed.component().is_none());
                let element = closed.element().unwrap();
                assert_eq!(observations.get(), 1);
                observations.set(2);
                parent_address.set(core::ptr::from_ref(element).addr());
                let Some(Op::Component(child)) = element.children.ops.first() else {
                    panic!("actual nested child")
                };
                assert_eq!(
                    child_address.get(),
                    core::ptr::from_ref(child.as_ref()).addr()
                );
            },
        )
        .unwrap();
    let complete = builder.finish().unwrap();
    assert_eq!(observations.get(), 2);
    let root = complete.view().region().ops().next().unwrap();
    let Op::Element(element) = root.raw() else {
        panic!("actual root")
    };
    assert_eq!(
        parent_address.get(),
        core::ptr::from_ref(element.as_ref()).addr()
    );
    let child = root.children().unwrap().ops().next().unwrap();
    let Op::Component(component) = child.raw() else {
        panic!("actual child")
    };
    assert_eq!(
        child_address.get(),
        core::ptr::from_ref(component.as_ref()).addr()
    );
    assert_eq!(
        child.header().unwrap().attributes().next().unwrap().value(),
        AttributeTextValue::Text(JsStringValue::Utf16(lone))
    );
}

#[test]
fn a_caught_post_close_observer_unwind_cannot_publish_the_completed_raw_header() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attrs = builder.attributes();
    attrs.text("data-value", "&amp;", JsStringValue::Utf8("&"), SPAN);
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = builder.region().element_observed(
            "section",
            Namespace::Html,
            attrs,
            SPAN,
            |_, _| {},
            |closed| {
                assert!(closed.element().is_some());
                panic!("source observation interrupted after actual close");
            },
        );
    }));
    assert!(failed.is_err());
    builder.region().text("later", SPAN).unwrap();
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::InterruptedObservation { .. }
    ));
    let Some(Op::Element(element)) = rejected.parts.root.ops.first() else {
        panic!("retained closed header")
    };
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
    assert!(matches!(rejected.parts.root.ops.last(), Some(Op::Text(_))));
}

#[test]
fn an_observation_unwind_preserves_the_first_ignored_child_error() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let attrs = builder.attributes();
    let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = builder.region().element_observed(
            "section",
            Namespace::Html,
            attrs,
            SPAN,
            |region, _| {
                let mut attrs = region.attributes();
                attrs.boolean("hidden", Span::new(0, u32::MAX));
                let _ = region.component("Child", attrs, SPAN, |_, _| {});
            },
            |closed| {
                assert!(closed.element().is_some());
                panic!("observer interrupted after earlier child failure");
            },
        );
    }));
    assert!(failed.is_err());
    let rejected = builder.finish().unwrap_err();
    assert!(matches!(
        rejected.error,
        TextBuildError::Tree(L2TemplateError::InvalidSpan { .. })
    ));
    assert!(matches!(
        rejected.parts.root.ops.first(),
        Some(Op::Element(_))
    ));
}

#[test]
fn prepared_selector_removal_moves_both_roles_before_actual_close() {
    let arena = Allocator::new();
    let mut builder = SemanticBuilder::new(&arena, SOURCE).unwrap();
    let mut attributes = builder.attributes();
    attributes.text_named(
        "raw-is",
        JsStringValue::Utf8("is"),
        "raw-selected",
        JsStringValue::Utf8("selected"),
        SPAN,
    );
    attributes.text_named(
        "raw-key",
        JsStringValue::Utf8("key"),
        "&amp;",
        JsStringValue::Utf8("&"),
        SPAN,
    );
    attributes.boolean("hidden", SPAN);
    assert_eq!(attributes.len(), 3);
    assert!(attributes.remove_slot(0));
    assert_eq!(attributes.len(), 2);
    assert!(!attributes.remove_slot(2));
    builder
        .region()
        .element("section", Namespace::Html, attributes, SPAN, |_, _| {})
        .unwrap();
    let owner = builder.finish().unwrap();
    let slots: std::vec::Vec<_> = owner
        .view()
        .region()
        .ops()
        .next()
        .unwrap()
        .header()
        .unwrap()
        .attributes()
        .collect();
    assert_eq!(slots.len(), 2);
    let key = slots.first().unwrap();
    assert_eq!(key.name(), JsStringValue::Utf8("key"));
    assert_eq!(
        key.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&"))
    );
    assert_eq!(owner.changed.len(), 2);
    let hidden = slots.get(1).unwrap();
    assert_eq!(hidden.name(), JsStringValue::Utf8("hidden"));
    assert_eq!(hidden.value(), AttributeTextValue::Boolean);
}
