//! Static-only entry for production consumers that need no target realization.

use super::{Blockers, Contribution, State, StaticOwner};
use crate::decision::DecisionBuildError;
use vize_l0::{
    String, cstr,
    id::NodeId,
    pass::{NoRemarks, RemarkSink},
};
use vize_l0::{ensure_sufficient_stack, side_table::SideTable};
use vize_l2::provenance::{NoProvenance, ProvenanceRecord, ProvenanceSink};
use vize_l2::{
    op::{Namespace, Op, Region},
    walk::PageWalk,
};

/// Read-only optimization facts held beside their exact original L2 region.
/// This analysis cannot authorize native output or target admission.
pub struct StaticOwnerAnalysis<'owner, 'arena> {
    root: &'owner Region<'arena>,
    node_count: u32,
    owners: SideTable<StaticOwner>,
}

impl<'owner, 'arena> StaticOwnerAnalysis<'owner, 'arena> {
    /// Omitted optional facts, bound to the unchanged owner's existing id count.
    /// This performs no walk and grants no native-output authority.
    #[inline]
    pub fn empty(root: &'owner Region<'arena>, node_count: u32) -> Self {
        Self {
            root,
            node_count,
            owners: SideTable::new(),
        }
    }
    /// Retain only owned query values; detached values cannot authorize emission.
    #[inline]
    pub fn into_owners(self) -> SideTable<StaticOwner> {
        self.owners
    }

    #[inline]
    pub fn root(&self) -> &'owner Region<'arena> {
        self.root
    }
    #[inline]
    pub fn node_count(&self) -> u32 {
        self.node_count
    }
    #[inline]
    pub fn owners(&self) -> &SideTable<StaticOwner> {
        &self.owners
    }
}

/// Compute only shared static/hoist candidates, without target-specific facts.
/// Node count is derived by the same L2 PageWalk that mints every owner key.
pub fn build_static_owner_decisions<'owner, 'arena>(
    root: &'owner Region<'arena>,
) -> Result<StaticOwnerAnalysis<'owner, 'arena>, DecisionBuildError> {
    build_static_owner_decisions_observed(root, &mut NoProvenance, &mut NoRemarks)
}

/// The same static-only producer with the unchanged provenance and remarks.
pub fn build_static_owner_decisions_observed<'owner, 'arena>(
    root: &'owner Region<'arena>,
    provenance: &mut impl ProvenanceSink,
    remarks: &mut impl RemarkSink,
) -> Result<StaticOwnerAnalysis<'owner, 'arena>, DecisionBuildError> {
    let mut walk = PageWalk::new();
    let mut owners = SideTable::new();
    for op in &root.ops {
        visit(
            &mut walk,
            op,
            Namespace::Html,
            &mut owners,
            provenance,
            remarks,
        );
    }
    if walk.is_exhausted() {
        return Err(DecisionBuildError::NodeLimit);
    }
    Ok(StaticOwnerAnalysis {
        root,
        node_count: walk.minted(),
        owners,
    })
}

fn visit(
    walk: &mut PageWalk,
    op: &Op<'_>,
    namespace: Namespace,
    owners: &mut SideTable<StaticOwner>,
    provenance: &mut impl ProvenanceSink,
    remarks: &mut impl RemarkSink,
) -> Contribution {
    ensure_sufficient_stack(|| visit_guarded(walk, op, namespace, owners, provenance, remarks))
}

fn visit_guarded<P: ProvenanceSink, R: RemarkSink>(
    walk: &mut PageWalk,
    op: &Op<'_>,
    namespace: Namespace,
    owners: &mut SideTable<StaticOwner>,
    provenance: &mut P,
    remarks: &mut R,
) -> Contribution {
    let id = walk.mint();
    let mut state = State::enter(op, namespace);
    let mut blockers = Blockers::empty();
    let mut region = |ops: &[Op<'_>]| {
        for child in ops {
            let contribution = visit(
                walk,
                child,
                state.children_namespace,
                owners,
                provenance,
                remarks,
            );
            if R::ENABLED {
                blockers.note(&contribution, child.mnemonic());
            }
            state.absorb(contribution);
        }
    };
    match op {
        Op::Element(element) => {
            for _ in &element.bindings {
                walk.mint_attached();
            }
            for child in &element.children.ops {
                let contribution = visit(
                    walk,
                    child,
                    state.children_namespace,
                    owners,
                    provenance,
                    remarks,
                );
                if R::ENABLED {
                    blockers.note(&contribution, child.mnemonic());
                }
                state.absorb(contribution);
            }
        }
        Op::Component(component) => {
            for _ in &component.bindings {
                walk.mint_attached();
            }
            for child in &component.children.ops {
                let contribution = visit(
                    walk,
                    child,
                    state.children_namespace,
                    owners,
                    provenance,
                    remarks,
                );
                if R::ENABLED {
                    blockers.note(&contribution, child.mnemonic());
                }
                state.absorb(contribution);
            }
        }
        Op::If(conditional) => {
            for branch in &conditional.branches {
                region(&branch.region.ops);
            }
        }
        Op::And(conditional) => region(&conditional.region.ops),
        Op::For(loop_) => {
            for body in loop_.regions() {
                region(&body.ops);
            }
        }
        Op::OriginalFor(loop_) => region(&loop_.region.ops),
        Op::Slot(slot) => {
            for _ in &slot.bindings {
                walk.mint_attached();
            }
            for child in &slot.fallback.ops {
                let contribution = visit(
                    walk,
                    child,
                    state.children_namespace,
                    owners,
                    provenance,
                    remarks,
                );
                if R::ENABLED {
                    blockers.note(&contribution, child.mnemonic());
                }
                state.absorb(contribution);
            }
        }
        Op::Text(_) | Op::Interpolation(_) | Op::Comment(_) | Op::ChildValue(_) => {}
    }
    let (owner, contribution) = state.finish();
    if let (Some(id), Some(owner)) = (id, owner) {
        publish(provenance, id, op, owner);
        owners.insert(id, owner);
        if R::ENABLED {
            match op {
                Op::Element(element) => super::remarks::element(remarks, element, owner, &blockers),
                Op::Component(component) => super::remarks::component(remarks, component, owner),
                _ => {}
            }
        }
    }
    contribution
}

fn publish(provenance: &mut impl ProvenanceSink, id: NodeId, op: &Op<'_>, owner: StaticOwner) {
    provenance.record(|| {
        let level = match owner.static_level {
            crate::decision::StaticLevel::Dynamic => "not-static",
            crate::decision::StaticLevel::DynamicText => "dynamic-text",
            crate::decision::StaticLevel::Static => "fully-static",
        };
        let span = match op {
            Op::Element(element) => element.span,
            Op::Component(component) => component.span,
            _ => vize_l0::Span::new(0, 0),
        };
        ProvenanceRecord {
            rule: String::from("pass.hoist-static.fact"),
            node: Some(id),
            before: String::from(op.mnemonic()),
            after: cstr!(
                "level={level} props={} nested={} native={}",
                owner.hoist.props(),
                owner.nested_static,
                owner.native_descendants
            ),
            span,
        }
    });
}
