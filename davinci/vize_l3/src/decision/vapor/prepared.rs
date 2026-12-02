//! Vapor decisions for an input-neutral original region, without SFC authority.

use super::VaporAnalysis;
use crate::decision::{DecisionAnalysis, DecisionBuildError, build, policy::TargetPolicy};
use vize_l2::{OriginalRegion, artifact::L2Template};

/// The genuine original region and its internally computed Vapor facts stay paired.
/// No caller-supplied diagnostic analysis can authorize an original-region emit.
///
/// ```compile_fail
/// use vize_l2::artifact::L2Template;
/// use vize_l3::decision::vapor::build_prepared_vapor;
/// fn promote(artifact: &L2Template<'_>) { let _ = build_prepared_vapor(artifact); }
/// ```
/// ```compile_fail
/// use vize_l2::OriginalRegion;
/// use vize_l3::decision::{DecisionAnalysis, vapor::PreparedVapor};
/// fn foreign<'o, 'a>(region: OriginalRegion<'o, 'a>, analysis: DecisionAnalysis<'o, 'a>) {
///     let _ = PreparedVapor { region, analysis };
/// }
/// ```
/// ```compile_fail
/// use vize_l2::lang::tsrx::TsrxL2Templates;
/// use vize_l3::decision::vapor::build_prepared_vapor;
/// fn release(owner: TsrxL2Templates<'_>) {
///     let prepared = build_prepared_vapor(owner.original_regions().next().unwrap()).unwrap();
///     drop(owner);
///     let _ = prepared.artifact();
/// }
/// ```
pub struct PreparedVapor<'owner, 'arena> {
    region: OriginalRegion<'owner, 'arena>,
    analysis: DecisionAnalysis<'owner, 'arena>,
}

impl<'owner, 'arena> PreparedVapor<'owner, 'arena> {
    #[must_use]
    pub fn artifact(&self) -> &'owner L2Template<'arena> {
        self.region.artifact()
    }

    #[must_use]
    pub fn vapor(&self) -> Option<&VaporAnalysis<'owner, 'arena>> {
        self.analysis.vapor()
    }
}

/// Run the existing canonical L2-op kernel on the supplied genuine region.
/// The region supplies authority; generic facts alone supply none. SFC source,
/// selected setup and style policies remain in their existing separate entries.
pub fn build_prepared_vapor<'owner, 'arena>(
    region: OriginalRegion<'owner, 'arena>,
) -> Result<PreparedVapor<'owner, 'arena>, DecisionBuildError> {
    let analysis = build::build_decisions(region.artifact(), TargetPolicy::Vapor)?;
    Ok(PreparedVapor { region, analysis })
}

#[cfg(test)]
mod tests;
