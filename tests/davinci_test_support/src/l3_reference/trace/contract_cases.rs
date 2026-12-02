//! Hand-authored observations, independent of the compiler's label writer.

use crate::l3_reference::{checker, fixtures, folio, matrix, schedule};

use super::{Backend, run};

#[test]
fn original_eighteen_kinds_keep_their_exact_observation_packet() {
    let program = folio::parse_program(include_str!("fixtures/original-kinds.folio")).unwrap();
    assert_eq!(program.ops.len(), 18);
    assert_eq!(
        matrix::reference_trace_text(&program),
        include_str!("fixtures/original-kinds.trace")
    );
    assert_eq!(matrix::check_ladder(&fixtures()), Ok(8));
}

#[test]
fn component_use_packet_keeps_host_continuations_out_of_lazy_region_effects() {
    let program = folio::parse_program(include_str!("fixtures/component-uses.folio")).unwrap();
    assert_eq!(program.ops.len(), 12);
    assert_eq!(
        matrix::reference_trace_text(&program),
        include_str!("fixtures/component-uses.trace")
    );
    assert_eq!(checker::violations(&program), Vec::<&str>::new());
    for backend in Backend::ALL {
        let trace = run(backend, &program);
        for (from, to) in [
            (0, 1),
            (1, 2),
            (2, 3),
            (3, 4),
            (4, 5),
            (5, 7),
            (7, 9),
            (9, 11),
        ] {
            assert!(schedule::precedes(&trace, from, to));
        }
    }
    assert_eq!(
        program
            .edges
            .iter()
            .filter(|edge| edge.kind == crate::l3_reference::program::EdgeKind::EffectOrder)
            .map(|edge| (edge.source, edge.target))
            .collect::<Vec<_>>(),
        [
            (0, 1),
            (1, 2),
            (2, 3),
            (3, 4),
            (4, 5),
            (5, 7),
            (7, 9),
            (9, 11)
        ]
    );
}

#[test]
fn appended_kinds_parse_in_stable_order_after_the_original_eighteen() {
    use crate::l3_reference::program::OpKind;
    let packet = include_str!("fixtures/original-kinds.folio");
    let original = folio::parse_program(packet).unwrap();
    let original_kinds = original.ops.iter().map(|op| op.kind).collect::<Vec<_>>();
    assert_eq!(&OpKind::ALL[..18], original_kinds.as_slice());
    assert_eq!(
        &OpKind::ALL[18..],
        [
            OpKind::EvaluateCallee,
            OpKind::SlotProbeLate,
            OpKind::SlotProbeOnce,
            OpKind::RenderSlotProbeOnce,
            OpKind::DefaultSlotValue,
            OpKind::SlotObjectProperties,
        ]
    );
    assert_eq!(OpKind::parse("l3.slot-probe"), None);
}
