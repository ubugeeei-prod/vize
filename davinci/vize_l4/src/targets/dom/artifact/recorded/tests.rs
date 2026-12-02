//! Real prepared-owner emission, including the recorded/composed link order.
#![expect(
    clippy::unwrap_used,
    reason = "bounded real prepared-owner fixtures must emit successfully"
)]

use super::{RecordedDomEmit, emit_dom_recorded_with_options};
use crate::targets::dom::analysis::{TransformProfile, run_transform_with_profile};
use crate::targets::dom::artifact::buf::DomRecorded;
use crate::targets::dom::artifact::run::emit_dom_observed_into;
use crate::targets::dom::artifact::{DomEmitOptions, emit_dom_with_options};
use vize_l0::pass::NoObserver;
use vize_l0::{Allocator, Span};
use vize_l1_to_l2::{LegacyCaps, Lowered};

#[test]
fn prepared_recording_keeps_plain_emit_and_actual_sink_link_order() {
    let source = "// é😀\r\nexport const Badge = () => <div title=\"é😀\">{1 + 2}</div>;\r\n";
    let allocator = Allocator::new();
    let module = vize_l1::markup::tsrx::parse(&allocator, source);
    assert!(module.is_clean());
    let regions = vize_l2::lang::tsrx::lower(&allocator, &module).unwrap();
    let mut regions = regions.into_regions();
    assert_eq!(regions.len(), 1);
    let region = regions.remove(0);
    let mut lowered: Lowered<'_> = Lowered {
        allocator: &allocator,
        op_count: region.artifact().node_count(),
        artifact: region.into_artifact().into_parts(),
        diagnostics: Default::default(),
        consumed_expressions: Default::default(),
        caps: LegacyCaps::VUE3,
    };
    let prepared = run_transform_with_profile(
        &mut lowered,
        &mut NoObserver,
        TransformProfile::DEFAULT
            .without_static_analysis()
            .without_complexity_analysis(),
    );
    let options = DomEmitOptions {
        inline: true,
        hoist_static: false,
        ..DomEmitOptions::DEFAULT
    };
    let plain = emit_dom_with_options(&prepared, &options).unwrap();
    let mut recorded = emit_dom_recorded_with_options(&prepared, &options).unwrap();
    assert_eq!(recorded.emit, plain);
    assert!(recorded.budget.is_none());
    let mut sink = DomRecorded::default();
    let observed =
        emit_dom_observed_into(&prepared, &options, false, false, true, &mut sink).unwrap();
    let (links, composed) = sink.into_parts(source, observed.emit.code.as_str());
    assert_eq!(recorded.links, links.links());
    assert_eq!(recorded.composed, composed);
    assert!(recorded.links.iter().any(|link| {
        source
            .get(link.authored.start as usize..link.authored.end as usize)
            .is_some_and(|text| text == "div")
    }));
    let expression_start = u32::try_from(source.find("1 + 2").unwrap()).unwrap();
    let expression_link = recorded
        .links
        .iter()
        .find(|link| link.authored.start == expression_start)
        .unwrap();
    assert_eq!(
        expression_link.authored,
        Span::new(expression_start, expression_start + 5)
    );
    let mut expected = alloc::vec::Vec::new();
    let mut additions = recorded.composed.iter().peekable();
    for (index, link) in recorded.links.iter().enumerate() {
        while additions.peek().is_some_and(|(at, _)| *at == index) {
            expected.push(additions.next().unwrap().1.clone());
        }
        expected.push(link.clone());
    }
    expected.extend(additions.map(|(_, link)| link.clone()));
    recorded.merge_composed();
    assert_eq!(recorded.links, expected);
    assert!(recorded.composed.is_empty());
    // The neutral record shape remains available at the old public API path.
    let _: crate::targets::dom::artifact::RecordedDomEmit = recorded;
    let _: Option<RecordedDomEmit> = None;
}
