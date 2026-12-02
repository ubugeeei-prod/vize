//! Closed owning-API relocation adapter; no analysis is implemented here.
use serde_json::{Value, json};
use vize_l0::{
    Allocator, SourceBlock, Span,
    id::NodeId,
    pass::{PassFailure, PassObserver},
};
use vize_l1::{
    container::vue::CheckedTemplateBlock,
    markup::{SurfaceError, SurfaceTree},
};

#[cfg(all(feature = "baseline-api", feature = "candidate-api"))]
compile_error!("choose exactly one owning API");
#[cfg(not(any(feature = "baseline-api", feature = "candidate-api")))]
compile_error!("an owning API feature is mandatory");
#[cfg(feature = "baseline-api")]
pub type Query<'a> = vize_l1_to_l2::pass::template::OriginalTemplate<'a>;
#[cfg(feature = "candidate-api")]
pub type Query<'a> = vize_l4::targets::dom::analysis::template::TemplateQuery<'a>;
#[cfg(feature = "baseline-api")]
pub type Analysis = vize_l1_to_l2::pass::template::TemplateAnalysis;
#[cfg(feature = "candidate-api")]
pub type Analysis = vize_l3::decision::template_queries::TemplateAnalysis;

pub fn query<'a>(
    arena: &'a Allocator,
    selected: CheckedTemplateBlock<'_, 'a>,
    observer: &mut impl PassObserver,
) -> Result<Query<'a>, PassFailure> {
    #[cfg(feature = "baseline-api")]
    {
        Query::analyze(arena, selected, observer)
    }
    #[cfg(feature = "candidate-api")]
    {
        Query::analyze(
            vize_l1_to_l2::pass::template::ParsedTemplate::parse(arena, selected),
            observer,
        )
    }
}
pub fn block<'a>(query: &Query<'a>) -> SourceBlock<'a> {
    #[cfg(feature = "baseline-api")]
    {
        query.block()
    }
    #[cfg(feature = "candidate-api")]
    {
        query.owner().block()
    }
}
pub fn opening(query: &Query<'_>) -> Span {
    #[cfg(feature = "baseline-api")]
    {
        query.open_tag()
    }
    #[cfg(feature = "candidate-api")]
    {
        query.owner().open_tag()
    }
}
pub fn tree<'q, 'a>(query: &'q Query<'a>) -> &'q SurfaceTree<'a> {
    #[cfg(feature = "baseline-api")]
    {
        query.l1ir()
    }
    #[cfg(feature = "candidate-api")]
    {
        query.owner().l1ir()
    }
}
pub fn syntax<'q, 'a>(query: &'q Query<'a>) -> &'q [SurfaceError] {
    #[cfg(feature = "baseline-api")]
    {
        query.syntax_errors()
    }
    #[cfg(feature = "candidate-api")]
    {
        query.owner().syntax_errors()
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Row {
    pub level: u8,
    pub props: bool,
    pub subtree: bool,
    pub nested: bool,
    pub native: bool,
    pub foreign: bool,
}
impl Row {
    pub fn wire(self) -> Value {
        json!({"level":self.level,"props_hoistable":self.props,"subtree_hoistable":self.subtree,"nested_static":self.nested,"native_descendants":self.native,"foreign":self.foreign})
    }
    pub fn tuple(self) -> (u8, bool, bool, bool, bool, bool) {
        (
            self.level,
            self.props,
            self.subtree,
            self.nested,
            self.native,
            self.foreign,
        )
    }
}
#[cfg(feature = "baseline-api")]
fn row(value: &vize_l2::analysis::static_facts::StaticAnalysis) -> Row {
    use vize_l2::analysis::static_facts::StaticLevel;
    let level = match value.level {
        StaticLevel::NotStatic => 0,
        StaticLevel::HasDynamicText => 1,
        StaticLevel::FullyStatic => 2,
    };
    Row {
        level,
        props: value.props_hoistable,
        subtree: value.level == StaticLevel::FullyStatic,
        nested: value.nested_static,
        native: value.native_descendants,
        foreign: value.foreign,
    }
}
#[cfg(feature = "candidate-api")]
fn row(value: &vize_l3::decision::StaticOwner) -> Row {
    use vize_l3::decision::StaticLevel;
    Row {
        level: match value.static_level {
            StaticLevel::Dynamic => 0,
            StaticLevel::DynamicText => 1,
            StaticLevel::Static => 2,
        },
        props: value.hoist.props(),
        subtree: value.hoist.subtree(),
        nested: value.nested_static,
        native: value.native_descendants,
        foreign: value.foreign,
    }
}
pub fn rows(analysis: &Analysis) -> Vec<(NodeId, Row)> {
    #[cfg(feature = "baseline-api")]
    let values = analysis.static_facts.sorted_entries();
    #[cfg(feature = "candidate-api")]
    let values = analysis.static_owners.sorted_entries();
    values
        .into_iter()
        .map(|(id, value)| (id, row(value)))
        .collect()
}
#[inline]
pub fn lookup(analysis: &Analysis, id: NodeId) -> Option<Row> {
    #[cfg(feature = "baseline-api")]
    let value = analysis.static_facts.get(id);
    #[cfg(feature = "candidate-api")]
    let value = analysis.static_owners.get(id);
    value.map(row)
}
pub fn rows_wire(analysis: &Analysis) -> Value {
    Value::Array(
        rows(analysis)
            .into_iter()
            .map(|(id, row)| json!({"id":id.index(),"fact":row.wire()}))
            .collect(),
    )
}
/// Independent preserved old compact producer, used only outside windows.
pub fn verify_old_compact(query: &Query<'_>) -> Value {
    use vize_l0::pass::NoRemarks;
    use vize_l2::provenance::NoProvenance;
    let lower = query.l2ir();
    #[cfg(feature = "baseline-api")]
    let old = vize_l2::analysis::template::run(
        &lower.artifact.root,
        lower.op_count,
        &mut NoProvenance,
        &mut NoRemarks,
    );
    #[cfg(feature = "candidate-api")]
    let old = davinci_test_support::static_facts_reference::composed::run(
        &lower.artifact.root,
        lower.op_count,
        &mut NoProvenance,
        &mut NoRemarks,
    );
    #[cfg(feature = "candidate-api")]
    use davinci_test_support::static_facts_reference::StaticLevel as OldLevel;
    #[cfg(feature = "baseline-api")]
    use vize_l2::analysis::static_facts::StaticLevel as OldLevel;
    let old_rows: Vec<_> = old
        .static_facts
        .sorted_entries()
        .into_iter()
        .map(|(id, value)| {
            let level = match value.level {
                OldLevel::NotStatic => 0,
                OldLevel::HasDynamicText => 1,
                OldLevel::FullyStatic => 2,
            };
            (
                id,
                Row {
                    level,
                    props: value.props_hoistable,
                    subtree: value.level == OldLevel::FullyStatic,
                    nested: value.nested_static,
                    native: value.native_descendants,
                    foreign: value.foreign,
                },
            )
        })
        .collect();
    assert!(
        rows(query.analysis()) == old_rows,
        "preserved old compact owner rows diverged"
    );
    assert!(
        query.analysis().complexity == old.complexity,
        "preserved compact complexity diverged"
    );
    assert_eq!(query.analysis().op_visits, old.op_visits);
    json!({"authority":"preserved pre-migration compact producer; untimed","owner_rows":old_rows.into_iter().map(|(id,row)|json!({"id":id.index(),"fact":row.wire()})).collect::<Vec<_>>(),"complexity":super::wire::complexity(&old.complexity),"op_visits":old.op_visits})
}
