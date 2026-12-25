//! Borrowed, native L2-node decisions beside a sealed canonical artifact.
//!
//! One enter/leave walk owns every id; placement stays inline until analyzed.

use alloc::vec::Vec;

mod error;
mod walk;
pub use error::DecisionBuildError;
mod levels;
use super::attribute_value::OriginalAttributeCursor;
use super::dom::vue::policy::{FileReads, NoReads};
use super::dom::{DomExpressionAnalysis, LiteralExpressions, build::DomBuilder};
use super::ssr::build::SsrBuilder;
use super::vapor::build::VaporBuilder;
use levels::Levels;

use super::{
    ControlRegion, DecisionAnalysis, NodeDecision,
    policy::{BindingOwner, TargetPolicy},
};
use vize_ir_l2::{artifact::L2Template, file::L2Ir, lang::js::NativeSelectedSetup};
use vize_shared_lib::{id::NodeId, side_table::SideTable};

/// Compute conservative shared facts for every canonical L2 node.
///
/// Neutral meaning never changes with the selected target. Output meaning
/// filters compile-time cloak markers and SSR native-element events only.
/// Authored comments, components and control ops stay dynamic. Slot-content
/// grouping, hoist/cache eligibility and production selection are unfinished.
pub fn build_decisions<'owner, 'arena>(
    artifact: &'owner L2Template<'arena>,
    policy: TargetPolicy,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    build_with(artifact, policy, &LiteralExpressions, None, &NoReads)
}

/// Apply explicit native expression-binding semantics in the same DOM walk.
pub fn build_dom_decisions<'owner, 'arena>(
    artifact: &'owner L2Template<'arena>,
    expressions: &impl DomExpressionAnalysis,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    build_with(artifact, TargetPolicy::Dom, expressions, None, &NoReads)
}

pub(in crate::decision) fn build_with<'owner, 'arena>(
    artifact: &'owner L2Template<'arena>,
    policy: TargetPolicy,
    expressions: &impl DomExpressionAnalysis,
    file: Option<&'owner L2Ir<'arena>>,
    reads: &impl FileReads<'owner, 'arena>,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    build_with_context(
        artifact,
        policy,
        expressions,
        file,
        reads,
        BuildContext::default(),
    )
}

pub(in crate::decision) fn build_with_original<'owner, 'arena>(
    l2ir: &'owner L2Ir<'arena>,
    policy: TargetPolicy,
    expressions: &impl DomExpressionAnalysis,
    reads: &impl FileReads<'owner, 'arena>,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    build_with_context(
        l2ir.artifact(),
        policy,
        expressions,
        Some(l2ir),
        reads,
        BuildContext {
            ssr_setup: None,
            vapor_setup: None,
            original_file: Some(l2ir),
        },
    )
}

pub(in crate::decision) fn build_with_ssr_setup<'owner, 'arena>(
    setup: &NativeSelectedSetup<'owner, 'arena>,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    let file = setup.l2ir();
    if !file.is_complete() {
        return Err(DecisionBuildError::IncompleteFile);
    }
    build_with_context(
        file.artifact(),
        TargetPolicy::Ssr,
        &LiteralExpressions,
        Some(file),
        &NoReads,
        BuildContext {
            ssr_setup: Some(setup),
            vapor_setup: None,
            original_file: Some(file),
        },
    )
}

pub(in crate::decision) fn build_with_vapor_setup<'owner, 'arena>(
    setup: &NativeSelectedSetup<'owner, 'arena>,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    let file = setup.l2ir();
    build_with_context(
        file.artifact(),
        TargetPolicy::Vapor,
        &LiteralExpressions,
        Some(file),
        &NoReads,
        BuildContext {
            ssr_setup: None,
            vapor_setup: Some(setup),
            original_file: Some(file),
        },
    )
}

fn build_with_context<'owner, 'arena>(
    artifact: &'owner L2Template<'arena>,
    policy: TargetPolicy,
    expressions: &impl DomExpressionAnalysis,
    file: Option<&'owner L2Ir<'arena>>,
    reads: &impl FileReads<'owner, 'arena>,
    context: BuildContext<'_, 'owner, 'arena>,
) -> Result<DecisionAnalysis<'owner, 'arena>, DecisionBuildError> {
    if context
        .original_file
        .is_some_and(|file| !file.native_text_values().is_empty())
    {
        return Err(DecisionBuildError::PreparedTextProfile);
    }
    let mut builder = Builder {
        policy,
        original_attributes: context
            .original_file
            .map(|file| OriginalAttributeCursor::new(file, artifact))
            .transpose()?,
        node_count: artifact.node_count(),
        frames: Vec::new(),
        nodes: SideTable::new(),
        controls: SideTable::new(),
        #[cfg(feature = "static-hoist-decisions")]
        static_owners: SideTable::new(),
        ssr: (policy == TargetPolicy::Ssr).then(|| match context.ssr_setup {
            Some(setup) => SsrBuilder::new_setup(setup),
            None => SsrBuilder::new(),
        }),
        vapor: (policy == TargetPolicy::Vapor).then(|| VaporBuilder::new(context.vapor_setup)),
        dom: (policy == TargetPolicy::Dom)
            .then(|| DomBuilder::new(expressions, artifact.root().ops.len(), file, reads)),
    };
    let mut failure = None;
    artifact
        .visit_events(&mut |event| {
            if failure.is_none() {
                failure = builder.visit(event).err();
            }
        })
        .map_err(|_| DecisionBuildError::NodeLimit)?;
    if let Some(error) = failure {
        return Err(error);
    }
    let original_attributes = builder
        .original_attributes
        .take()
        .map(OriginalAttributeCursor::finish)
        .transpose()?;
    let dom = builder.dom.take().map(DomBuilder::finish);
    let ssr = builder.ssr.take().map(SsrBuilder::finish);
    let vapor = builder.vapor.take().map(VaporBuilder::finish);
    Ok(DecisionAnalysis {
        artifact,
        tables: builder.finish()?,
        original_attributes,
        dom,
        ssr,
        vapor,
    })
}

#[derive(Default)]
struct BuildContext<'facts, 'owner, 'arena> {
    ssr_setup: Option<&'facts NativeSelectedSetup<'owner, 'arena>>,
    vapor_setup: Option<&'facts NativeSelectedSetup<'owner, 'arena>>,
    original_file: Option<&'owner L2Ir<'arena>>,
}

struct Builder<'facts, 'owner, 'arena, F, R> {
    policy: TargetPolicy,
    original_attributes: Option<OriginalAttributeCursor<'owner, 'arena>>,
    node_count: u32,
    frames: Vec<Frame>,
    nodes: SideTable<NodeDecision>,
    controls: SideTable<ControlRegion>,
    #[cfg(feature = "static-hoist-decisions")]
    static_owners: SideTable<super::StaticOwner>,
    dom: Option<DomBuilder<'facts, 'owner, 'arena, F, R>>,
    ssr: Option<SsrBuilder<'facts, 'owner, 'arena>>,
    vapor: Option<VaporBuilder<'facts, 'owner, 'arena>>,
}

/// One open region op, released at its matching leave event.
struct Frame {
    id: NodeId,
    levels: Levels,
    owner: Option<BindingOwner>,
    control: Option<NodeId>,
    child_control: Option<NodeId>,
    dynamic_bindings: Vec<NodeId>,
    #[cfg(feature = "static-hoist-decisions")]
    static_owner: super::static_owner::State,
}

#[cfg(test)]
mod tests;

#[cfg(feature = "client-server-decisions")]
pub(in crate::decision) mod paired;
