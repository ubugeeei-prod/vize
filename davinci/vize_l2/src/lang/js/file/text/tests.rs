extern crate std;

use super::TextIrProducer;
use crate::artifact::L2TemplateError;
use crate::attribute_text::{AttributeTextValue, ForeignAttribute, TextBuildError};
use crate::file::{Declaration, L2Ir, L2IrIssueKind, TemplatePolicy, TemplateScope};
use crate::lang::js::file::{L2IrProducer, ProgramInput, ProgramScope};
use crate::op::{Namespace, Op};
use oxc_parser::Parser;
use oxc_span::SourceType;
use std::format;
use std::panic::{AssertUnwindSafe, catch_unwind};
use vize_l0::{Allocator, SourceRoot, Span, js_string::JsStringValue};

#[derive(Clone, Copy)]
struct Visible;
impl TemplatePolicy for Visible {
    fn visible(self, _: &Declaration) -> bool {
        true
    }
}
const SOURCE: &str = "<section title='&amp;'><span hidden /></section>";
const SPAN: Span = Span::new(0, 48);

fn packets(file: &L2Ir<'_>) -> std::string::String {
    format!(
        "{:?}|{:?}|{:?}|{:?}|{:?}|{:?}|{:?}|{:?}",
        file.units(),
        file.scopes(),
        file.bindings()
            .filter_map(|binding| binding.declaration())
            .collect::<std::vec::Vec<_>>(),
        file.references(),
        file.exports(),
        file.imports(),
        file.issues(),
        file.template_issues()
    )
}

#[test]
fn empty_file_carries_only_its_actual_empty_root() {
    let arena = Allocator::new();
    let owner = TextIrProducer::new(&arena, "").unwrap().finish().unwrap();
    assert_eq!(owner.file().artifact().node_count(), 0);
    assert_eq!(owner.view().region().ops().count(), 0);
    assert!(owner.file().is_complete());
}

#[test]
fn changed_fields_survive_nested_header_growth_and_owner_movement() {
    let arena = Allocator::new();
    let name = [0xd800, 0x6b];
    let value = [0xdc00, 0x26];
    let mut producer = TextIrProducer::new(&arena, SOURCE).unwrap();
    producer
        .template_region(TemplateScope::Root, Visible, |region| {
            let mut attributes = region.attributes();
            for _ in 0..80 {
                attributes.boolean("hidden", SPAN);
            }
            attributes.text_named(
                "raw-key",
                JsStringValue::Utf16(&name),
                "&amp;",
                JsStringValue::Utf16(&value),
                SPAN,
            );
            region
                .element("section", Namespace::Html, attributes, SPAN, |child, _| {
                    let mut attributes = child.attributes();
                    attributes.text("title", "&amp;", JsStringValue::Utf8("&"), SPAN);
                    child
                        .element("span", Namespace::Html, attributes, SPAN, |_, _| {})
                        .unwrap();
                })
                .unwrap();
            19usize
        })
        .unwrap();
    let owner = (producer.finish().unwrap(), 7).0;
    let op = owner.view().region().ops().next().unwrap();
    assert!(op.projected_text().is_none());
    let slot = op.header().unwrap().attributes().nth(80).unwrap();
    assert_eq!(slot.name(), JsStringValue::Utf16(&name));
    assert_eq!(
        slot.value(),
        AttributeTextValue::Text(JsStringValue::Utf16(&value))
    );
    let copy = slot.attribute().clone();
    assert_eq!(slot.name_for(&copy), Err(ForeignAttribute));
    assert_eq!(slot.value_for(&copy), Err(ForeignAttribute));
    let nested = op
        .children()
        .unwrap()
        .ops()
        .next()
        .unwrap()
        .header()
        .unwrap()
        .attributes()
        .next()
        .unwrap();
    assert_eq!(
        nested.value(),
        AttributeTextValue::Text(JsStringValue::Utf8("&"))
    );
}

#[test]
fn admitted_program_uses_the_same_ordinary_recorded_rows() {
    let arena = Allocator::new();
    let source = "import value from 'dep'; export const count = value;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let parsed = Parser::new(&arena, source, SourceType::mjs()).parse_observed();
    assert!(parsed.diagnostics().is_empty());
    let mut ordinary = L2IrProducer::new(&arena, source).unwrap();
    ordinary
        .program(
            ProgramInput::checked(parsed.admitted().unwrap(), block, 3).unwrap(),
            ProgramScope::Module,
        )
        .unwrap();
    let ordinary = ordinary.finish().unwrap();
    let mut text = TextIrProducer::new(&arena, source).unwrap();
    text.program(
        ProgramInput::checked(parsed.admitted().unwrap(), block, 3).unwrap(),
        ProgramScope::Module,
    )
    .unwrap();
    let text = text.finish().unwrap();
    assert_eq!(packets(&ordinary), packets(text.file()));
    assert_eq!(ordinary.is_complete(), text.file().is_complete());
}

#[test]
fn text_coverage_never_clears_recorded_file_profile_issues() {
    let arena = Allocator::new();
    let source = "var value = 1;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let parsed = Parser::new(&arena, source, SourceType::cjs()).parse_observed();
    let mut ordinary = L2IrProducer::new(&arena, source).unwrap();
    ordinary
        .program(
            ProgramInput::checked(parsed.admitted().unwrap(), block, 0).unwrap(),
            ProgramScope::Module,
        )
        .unwrap();
    let ordinary = ordinary.finish().unwrap();
    let mut text = TextIrProducer::new(&arena, source).unwrap();
    text.program(
        ProgramInput::checked(parsed.admitted().unwrap(), block, 0).unwrap(),
        ProgramScope::Module,
    )
    .unwrap();
    let text = text.finish().unwrap();
    assert_eq!(packets(&ordinary), packets(text.file()));
    assert!(!text.file().is_complete());
    assert!(
        text.file()
            .issues()
            .iter()
            .any(|issue| issue.kind == L2IrIssueKind::InvalidProfile)
    );
}

#[test]
fn ignored_missing_scope_refuses_the_semantic_file() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, "").unwrap();
    assert_eq!(
        text.template_region(TemplateScope::LastUnit, Visible, |_| 1),
        Err(L2IrIssueKind::InvalidSpan)
    );
    let rejected = text.finish().unwrap_err();
    assert!(matches!(
        rejected.template.error,
        TextBuildError::Tree(L2TemplateError::InvalidSpan { .. })
    ));
}

#[test]
fn ignored_nested_factory_error_cannot_publish_a_complete_file() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, SOURCE).unwrap();
    text.template_region(TemplateScope::Root, Visible, |region| {
        let attributes = region.attributes();
        region
            .element("section", Namespace::Html, attributes, SPAN, |child, _| {
                let _ = child.text("outside", Span::new(1000, 1001));
            })
            .unwrap();
    })
    .unwrap();
    assert!(matches!(
        text.finish().unwrap_err().template.error,
        TextBuildError::Tree(L2TemplateError::InvalidSpan { .. })
    ));
}

#[test]
fn caught_pre_mint_driver_unwind_stays_interrupted_after_another_callback() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, SOURCE).unwrap();
    assert!(
        catch_unwind(AssertUnwindSafe(|| {
            let _ = text.template_region(TemplateScope::Root, Visible, |_| {
                panic!("before first actual mint")
            });
        }))
        .is_err()
    );
    text.template_region(TemplateScope::Root, Visible, |region| {
        region.comment("after", SPAN).unwrap();
    })
    .unwrap();
    let rejected = text.finish().unwrap_err();
    assert!(matches!(
        rejected.template.error,
        TextBuildError::InterruptedFile { .. }
    ));
}

#[test]
fn caught_post_close_driver_unwind_retains_raw_tree_and_refuses_text_proof() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, SOURCE).unwrap();
    assert!(
        catch_unwind(AssertUnwindSafe(|| {
            let _ = text.template_region(TemplateScope::Root, Visible, |region| {
                let mut attributes = region.attributes();
                attributes.text("title", "&amp;", JsStringValue::Utf8("&"), SPAN);
                region
                    .element("section", Namespace::Html, attributes, SPAN, |_, _| {})
                    .unwrap();
                panic!("after actual changed header close");
            });
        }))
        .is_err()
    );
    let rejected = text.finish().unwrap_err();
    assert!(matches!(
        rejected.template.error,
        TextBuildError::InterruptedFile { .. }
    ));
    let Some(Op::Element(element)) = rejected.template.parts.root.ops.first() else {
        panic!("retained actual closed element");
    };
    assert_eq!(element.attributes.first().unwrap().value, Some("&amp;"));
}

#[test]
fn observed_close_unwind_keeps_the_first_error_and_file_interruption() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, SOURCE).unwrap();
    assert!(
        catch_unwind(AssertUnwindSafe(|| {
            let _ = text.template_region(TemplateScope::Root, Visible, |region| {
                let attributes = region.attributes();
                let _ = region.element_observed(
                    "section",
                    Namespace::Html,
                    attributes,
                    SPAN,
                    |_, _| {},
                    |closed| {
                        assert!(closed.element().is_some());
                        panic!("actual post-close observation");
                    },
                );
            });
        }))
        .is_err()
    );
    let rejected = text.finish().unwrap_err();
    assert!(matches!(
        rejected.template.error,
        TextBuildError::InterruptedObservation { .. }
    ));
    assert!(rejected.facts.template_walk.interruption().is_some());
}

#[test]
fn released_slot_allows_consuming_conversion_which_keeps_only_raw_fields() {
    let arena = Allocator::new();
    let mut text = TextIrProducer::new(&arena, SOURCE).unwrap();
    text.template_region(TemplateScope::Root, Visible, |region| {
        let mut attributes = region.attributes();
        attributes.text_named(
            "raw-key",
            JsStringValue::Utf8("key"),
            "&amp;",
            JsStringValue::Utf8("&"),
            SPAN,
        );
        region
            .element("section", Namespace::Html, attributes, SPAN, |_, _| {})
            .unwrap();
    })
    .unwrap();
    let owner = text.finish().unwrap();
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
        assert_eq!(slot.name(), JsStringValue::Utf8("key"));
        assert_eq!(
            slot.value(),
            AttributeTextValue::Text(JsStringValue::Utf8("&"))
        );
    }
    let ordinary = owner.into_ordinary();
    let Some(Op::Element(element)) = ordinary.artifact().root().ops.first() else {
        panic!("actual ordinary element");
    };
    let raw = element.attributes.first().unwrap();
    assert_eq!(raw.name, "raw-key");
    assert_eq!(raw.value, Some("&amp;"));
}
