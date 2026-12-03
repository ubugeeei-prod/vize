//! The shared L3 static-owner producer and original complexity scoring in one walk.
//! The existing ordinary L2 result container keeps resident query APIs unchanged.
//! Its arena-independent values grant no native-output or source authority.

use super::static_owner::{
    Blockers, ComponentState, Contribution, ElementState, SlotState, StaticOwner, Summary,
    children_namespace, remarks,
};
use vize_l0::pass::{PassFailure, PassObserver, Pipeline, RemarkSink, run_grouped_pipeline};
use vize_l0::{Span, ensure_sufficient_stack, id::NodeId};
use vize_l2::analysis::static_facts::{
    DESC as STATIC_OWNER_DESC, StaticAnalysis, StaticLevel as OldLevel,
};
use vize_l2::analysis::template_complexity as complexity;
use vize_l2::op::{DynamicName, Namespace, Op, Region};
use vize_l2::provenance::ProvenanceSink;
use vize_l2::walk::{PageWalk, assert_accounting};

mod publication;
#[cfg(test)]
mod tests;
use vize_l2::analysis::template::OwnerAnalysis;
pub use vize_l2::analysis::template::TemplateAnalysis;

/// Schema-1 attribution is retained when physical analysis ownership moves.
pub const PLAN: Pipeline = Pipeline::new("s2", &[STATIC_OWNER_DESC, complexity::DESC]);

// Resident queries outlive the lowering arena. Keep that ownership contract
// checked when either constituent grows a new field.
const _: () = {
    const fn assert_owned<T: 'static>() {}
    assert_owned::<TemplateAnalysis>();
};

/// Request both products through the unchanged grouped observer protocol.
pub fn analyze(
    root: &Region<'_>,
    node_count: u32,
    provenance: &mut impl ProvenanceSink,
    observer: &mut impl PassObserver,
) -> Result<TemplateAnalysis, PassFailure> {
    let mut output = None;
    run_grouped_pipeline(&PLAN, observer, |event, remarks| {
        if event.is_group_entry() {
            output = Some(run(root, node_count, provenance, remarks));
        }
        Ok(())
    })?;
    output.ok_or(PassFailure::new("template analysis group did not run"))
}

/// Compute static owners and the original ordered complexity breakdown once.
#[must_use]
pub fn run(
    region: &Region<'_>,
    node_count: u32,
    provenance: &mut impl ProvenanceSink,
    remarks: &mut impl RemarkSink,
) -> TemplateAnalysis {
    let mut roots = region.ops.as_slice();
    let mut ids = PageWalk::new();
    while let Some((Op::Text(_) | Op::Comment(_), rest)) = roots.split_first() {
        ids.mint();
        roots = rest;
    }
    if roots.is_empty() {
        assert_accounting(&ids, node_count, "hoist-static+template-complexity");
        return TemplateAnalysis {
            static_facts: OwnerAnalysis::default(),
            complexity: complexity::ComplexityAnalysis::empty(),
            op_visits: ids.visits(),
        };
    }
    let mut pass = Walk {
        ids,
        static_facts: OwnerAnalysis::default(),
        complexity: complexity::ComplexityAnalysis::empty(),
        provenance,
        remarks,
    };
    pass.region(roots, Namespace::Html, 0);
    assert_accounting(&pass.ids, node_count, "hoist-static+template-complexity");
    pass.complexity
        .contributions
        .sort_unstable_by_key(complexity::Contribution::sort_key);
    TemplateAnalysis {
        static_facts: pass.static_facts,
        complexity: pass.complexity,
        op_visits: pass.ids.visits(),
    }
}

/// Preserve the public ordinary fact schema without a second store or traversal.
#[inline]
fn ordinary_fact(fact: StaticOwner) -> StaticAnalysis {
    StaticAnalysis {
        level: match fact.static_level {
            super::StaticLevel::Dynamic => OldLevel::NotStatic,
            super::StaticLevel::DynamicText => OldLevel::HasDynamicText,
            super::StaticLevel::Static => OldLevel::FullyStatic,
        },
        props_hoistable: fact.hoist.props(),
        nested_static: fact.nested_static,
        native_descendants: fact.native_descendants,
        foreign: fact.foreign,
    }
}

struct Children {
    facts: Summary,
    blockers: Blockers,
}
impl Children {
    #[inline]
    fn empty() -> Self {
        Self {
            facts: Summary::empty(),
            blockers: Blockers::empty(),
        }
    }
}

struct Walk<'s, P, R> {
    ids: PageWalk,
    static_facts: OwnerAnalysis,
    complexity: complexity::ComplexityAnalysis,
    provenance: &'s mut P,
    remarks: &'s mut R,
}

impl<P: ProvenanceSink, R: RemarkSink> Walk<'_, P, R> {
    fn publish(&mut self, id: Option<NodeId>, owner: &str, span: Span, fact: StaticOwner) {
        if let Some(id) = id {
            publication::record(self.provenance, id, owner, span, fact);
            self.static_facts.insert(id, ordinary_fact(fact));
        }
    }

    fn region(&mut self, ops: &[Op<'_>], ns: Namespace, depth: u32) -> Children {
        let mut children = Children::empty();
        if ops.is_empty() {
            return children;
        }
        self.complexity.max_nesting = self.complexity.max_nesting.max(depth);
        ensure_sufficient_stack(|| {
            for op in ops {
                let contribution = self.op(op, ns, depth);
                if R::ENABLED {
                    children.blockers.note(&contribution, op.mnemonic());
                }
                children.facts.absorb(contribution);
            }
        });
        children
    }

    fn op(&mut self, op: &Op<'_>, ns: Namespace, depth: u32) -> Contribution {
        let id = self.ids.mint();
        match op {
            Op::Element(element) => {
                let inner = complexity::owner_bindings(
                    &mut self.ids,
                    &element.bindings,
                    depth,
                    &mut self.complexity,
                );
                let children = self.region(
                    &element.children.ops,
                    children_namespace(element.namespace, element.tag),
                    inner,
                );
                let (fact, contribution) = ElementState::new(element).finish(children.facts);
                self.publish(id, "ui.element", element.span, fact);
                if R::ENABLED {
                    remarks::element(self.remarks, element, fact, &children.blockers);
                }
                contribution
            }
            Op::Component(component) => {
                let inner = complexity::owner_bindings(
                    &mut self.ids,
                    &component.bindings,
                    depth,
                    &mut self.complexity,
                );
                let children = self.region(&component.children.ops, ns, inner);
                let (fact, contribution) =
                    ComponentState::new(component, ns).finish(children.facts);
                self.publish(id, "ui.component", component.span, fact);
                if R::ENABLED {
                    remarks::component(self.remarks, component, fact);
                }
                contribution
            }
            Op::Text(_) => Contribution::text(),
            Op::Comment(_) => Contribution::comment(),
            Op::Interpolation(value) => {
                complexity::score(value.expression, id, depth, &mut self.complexity);
                Contribution::interpolation()
            }
            Op::ChildValue(value) => {
                complexity::score(value.expression, id, depth, &mut self.complexity);
                Contribution::dynamic()
            }
            Op::If(test) => {
                for (index, branch) in test.branches.iter().enumerate() {
                    complexity::score_branch(branch, index, id, depth, &mut self.complexity);
                    self.region(&branch.region.ops, ns, depth + 1);
                }
                Contribution::dynamic()
            }
            Op::And(and) => {
                complexity::score_structure(
                    and.left.span(),
                    complexity::DecisionKind::If,
                    id,
                    depth,
                    &mut self.complexity,
                );
                complexity::score(and.left, id, depth, &mut self.complexity);
                self.region(&and.region.ops, ns, depth + 1);
                Contribution::dynamic()
            }
            Op::For(iteration) => {
                let source = iteration.binding.source;
                complexity::score_structure(
                    source.span(),
                    complexity::DecisionKind::For,
                    id,
                    depth,
                    &mut self.complexity,
                );
                complexity::score(source, id, depth, &mut self.complexity);
                self.region(&iteration.region.ops, ns, depth + 1);
                if let Some(empty) = iteration.empty_region() {
                    self.region(&empty.ops, ns, depth);
                }
                Contribution::dynamic()
            }
            Op::OriginalFor(iteration) => {
                complexity::score_structure(
                    iteration.span,
                    complexity::DecisionKind::For,
                    id,
                    depth,
                    &mut self.complexity,
                );
                self.region(&iteration.region.ops, ns, depth + 1);
                Contribution::dynamic()
            }
            Op::Slot(slot) => {
                if let DynamicName::Dynamic(name) = slot.name {
                    complexity::score(name, id, depth, &mut self.complexity);
                }
                let _ = complexity::owner_bindings(
                    &mut self.ids,
                    &slot.bindings,
                    depth,
                    &mut self.complexity,
                );
                self.region(&slot.fallback.ops, ns, depth);
                SlotState::new(slot).finish()
            }
        }
    }
}
