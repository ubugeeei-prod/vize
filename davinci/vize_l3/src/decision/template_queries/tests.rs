//! Compare the new producer against both untouched L2 producers and full observation streams.
#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "directed parity fixtures require complete rows and original page positions"
)]
extern crate std;

use super::*;
use alloc::{format, vec};
use vize_l0::{
    Allocator, String,
    pass::{
        NoObserver, PassEvent, PassObserver, Pipeline, Remark, observer::RecordedRemark,
        run_grouped_pipeline,
    },
};
use vize_l1::markup::parse;
use vize_l1_to_l2::{LegacyCaps, lower_with_caps};
use vize_l2::{
    analysis::{static_facts, template},
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    provenance::{NoProvenance, ProvenanceRecord},
};

mod depth;

#[derive(Default)]
struct Trace {
    events: std::vec::Vec<std::string::String>,
    remarks: std::vec::Vec<RecordedRemark>,
}
impl PassObserver for Trace {
    const REMARKS: bool = true;
    fn before_pipeline(&mut self, pipeline: &Pipeline) {
        self.events.push(format!("before:{pipeline:?}"));
    }
    fn after_pipeline(&mut self, pipeline: &Pipeline) {
        self.events.push(format!("after:{pipeline:?}"));
    }
    fn before_pass(&mut self, event: &PassEvent<'_>) {
        self.events.push(format!("before:{event:?}"));
    }
    fn after_pass(&mut self, event: &PassEvent<'_>) {
        self.events.push(format!("after:{event:?}"));
    }
    fn on_remark(&mut self, event: &PassEvent<'_>, remark: &Remark<'_>) {
        self.remarks.push(RecordedRemark::of(event, remark));
    }
}

fn compare(root: &Region<'_>, count: u32) -> TemplateAnalysis {
    let prefix = ProvenanceRecord {
        rule: String::from("retained.original.lowering"),
        node: None,
        before: String::from("authored source"),
        after: String::from("original lowerer record"),
        span: Span::new(0, 0),
    };
    let mut original_provenance = vec![prefix.clone()];
    let mut actual_provenance = vec![prefix.clone()];
    let mut original_trace = Trace::default();
    let mut actual_trace = Trace::default();
    let mut original = None;
    run_grouped_pipeline(
        &vize_l1_to_l2::pass::template::PLAN,
        &mut original_trace,
        |event, remarks| {
            if event.is_group_entry() {
                original = Some(template::run(
                    root,
                    count,
                    &mut original_provenance,
                    remarks,
                ));
            }
            Ok(())
        },
    )
    .unwrap();
    let original = original.unwrap();
    let actual = analyze(root, count, &mut actual_provenance, &mut actual_trace).unwrap();
    assert_eq!(
        actual.static_facts.sorted_entries(),
        original.static_facts.sorted_entries()
    );
    assert_eq!(actual.complexity, original.complexity);
    assert_eq!(actual.op_visits, original.op_visits);
    assert_eq!(
        actual_trace.events, original_trace.events,
        "all observer pass names/masks/groups"
    );
    assert_eq!(
        actual_trace.remarks, original_trace.remarks,
        "all ordered remark fields"
    );
    assert_eq!(actual_provenance.first(), Some(&prefix));
    assert_eq!(
        actual_provenance, original_provenance,
        "all ordered provenance fields"
    );
    for record in actual_provenance.iter().skip(1) {
        assert!(
            record.after.as_static_str().is_some(),
            "constant retained provenance storage"
        );
    }
    let separate = static_facts::run(root, count, &mut NoProvenance);
    assert_eq!(
        actual.static_facts.sorted_entries(),
        separate.sorted_entries()
    );
    assert_eq!(actual.complexity, complexity::run(root, count));
    let unobserved = analyze(root, count, &mut NoProvenance, &mut NoObserver).unwrap();
    assert_eq!(
        unobserved.static_facts.sorted_entries(),
        actual.static_facts.sorted_entries()
    );
    assert_eq!(unobserved.complexity, actual.complexity);
    actual
}

#[test]
fn original_query_rows_remarks_and_provenance_keep_the_same_public_values() {
    for source in [
        "<div id='x'><b>text</b></div>",
        "<div id='x'><!--comment-->{{ value }}</div>",
        "<div><b ref='node'/><i :id='1'/><Comp id='x'/></div>",
        "<div><b :ref='1'/><i .ref='1'/><i :class.attr='1'/></div>",
        "<div><b :[key]='1'/><i :id.unknown='1'/><i v-bind='obj'/></div>",
        "<div><b :id='Math.PI'/><i :id='1 as number'/></div>",
        "<div><b :id='(value) => value.toFixed(2)'/><i @click='handler'/></div>",
        "<svg><foreignObject><Comp id='x'/></foreignObject><Comp/></svg>",
        "<svg><desc><Comp id='x'/></desc><title><Comp/></title></svg>",
        "<math><Comp/><mi><Comp/></mi><mtext><Comp/></mtext></math>",
        "<div><template #default='{item}'><b v-if='item && ok'/></template></div>",
        "<Comp><template #default><span>slot</span></template></Comp>",
        "<div><slot :name='1'/><slot :name='name'/><slot :x='value'/></div>",
        "<div><b v-if='a && b'/><i v-else-if='b ? c : d'/><em v-else/></div>",
        "<div><template v-for='x in xs'><b :id='x'/><i/></template></div>",
        include_str!("../../../../vize_l1_to_l2/tests/fixtures/hoist/blockers.vue"),
        include_str!("../../../../vize_l1_to_l2/tests/fixtures/hoist/levels.vue"),
        include_str!("../../../../vize_l1_to_l2/tests/fixtures/hoist/positions.vue"),
    ] {
        let arena = Allocator::default();
        let (tree, errors) = parse(&arena, source);
        let lowered = lower_with_caps(&arena, &tree, &errors, LegacyCaps::VUE3);
        compare(&lowered.artifact.root, lowered.op_count);
    }
}

#[test]
fn empty_and_root_leaf_queries_do_not_invent_owner_rows() {
    for source in [
        "",
        "text",
        "<!--comment-->",
        "text<!--comment-->",
        "{{ value }}",
    ] {
        let arena = Allocator::default();
        let (tree, errors) = parse(&arena, source);
        let lowered = lower_with_caps(&arena, &tree, &errors, LegacyCaps::VUE3);
        let facts = compare(&lowered.artifact.root, lowered.op_count);
        assert!(facts.static_facts.is_empty());
    }
}

#[test]
fn host_empty_arms_keep_the_original_ids_and_enclosing_depth() {
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
    ));
    let arena = Allocator::new();
    let module = vize_l1::markup::tsrx::parse(&arena, source);
    let lowered = vize_l2::lang::tsrx::lower(&arena, &module).unwrap();
    let artifact = lowered.regions()[0].artifact();
    let facts = compare(artifact.root(), artifact.node_count());
    assert_eq!(
        facts
            .static_facts
            .sorted_entries()
            .iter()
            .map(|(id, _)| id.index())
            .collect::<std::vec::Vec<_>>(),
        [0, 2, 4, 6, 7, 9, 10, 12, 14]
    );
    assert_eq!(facts.complexity.max_nesting, 1);
}

#[test]
fn jsx_control_and_child_value_keep_the_original_decisions_and_ids() {
    let arena = Allocator::default();
    let source = "a && (b ? c : d)";
    let left = ExprRef::Js(JsExpr::parse_in(&arena, "a", Span::new(0, 1)).unwrap());
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "b ? c : d", Span::new(6, 15)).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .region()
        .and(left, Span::new(0, 16), |region, _| {
            region.child_value(value, Span::new(6, 15)).unwrap();
        })
        .unwrap();
    let artifact = builder.finish().unwrap();
    let facts = compare(artifact.root(), artifact.node_count());
    assert_eq!(facts.op_visits, 2);
    assert_eq!(
        (
            facts.complexity.contributions[0].op.unwrap().index(),
            facts.complexity.contributions[0].nesting
        ),
        (0, 0)
    );
    assert_eq!(
        (
            facts.complexity.contributions[1].op.unwrap().index(),
            facts.complexity.contributions[1].nesting
        ),
        (1, 1)
    );
}
