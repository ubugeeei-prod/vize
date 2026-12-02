//! SSR decisions for an input-neutral original region, without SFC authority.

use super::SsrAnalysis;
use crate::decision::{DecisionAnalysis, DecisionBuildError, build, policy::TargetPolicy};
use vize_l2::{OriginalRegion, artifact::L2Template};

/// The genuine original region and its internally computed SSR facts stay paired.
/// No caller-supplied diagnostic analysis can authorize an original-region emit.
///
/// ```compile_fail
/// use vize_l2::artifact::L2Template;
/// use vize_l3::decision::ssr::build_prepared_ssr;
/// fn promote(artifact: &L2Template<'_>) { let _ = build_prepared_ssr(artifact); }
/// ```
/// ```compile_fail
/// use vize_l2::OriginalRegion;
/// use vize_l3::decision::{DecisionAnalysis, ssr::PreparedSsr};
/// fn foreign<'o, 'a>(region: OriginalRegion<'o, 'a>, analysis: DecisionAnalysis<'o, 'a>) {
///     let _ = PreparedSsr { region, analysis };
/// }
/// ```
/// ```compile_fail
/// use vize_l2::lang::tsrx::TsrxL2Templates;
/// use vize_l3::decision::ssr::build_prepared_ssr;
/// fn release(owner: TsrxL2Templates<'_>) {
///     let prepared = build_prepared_ssr(owner.original_regions().next().unwrap()).unwrap();
///     drop(owner);
///     let _ = prepared.artifact();
/// }
/// ```
pub struct PreparedSsr<'owner, 'arena> {
    region: OriginalRegion<'owner, 'arena>,
    analysis: DecisionAnalysis<'owner, 'arena>,
}

impl<'owner, 'arena> PreparedSsr<'owner, 'arena> {
    #[must_use]
    pub fn artifact(&self) -> &'owner L2Template<'arena> {
        self.region.artifact()
    }

    #[must_use]
    pub fn ssr(&self) -> Option<&SsrAnalysis<'owner, 'arena>> {
        self.analysis.ssr()
    }
}

/// Run the existing canonical L2-op kernel on the supplied genuine region.
/// The region supplies authority; generic facts alone supply none. SFC source,
/// selected setup and style policies remain in their existing separate entries.
pub fn build_prepared_ssr<'owner, 'arena>(
    region: OriginalRegion<'owner, 'arena>,
) -> Result<PreparedSsr<'owner, 'arena>, DecisionBuildError> {
    let analysis = build::build_decisions(region.artifact(), TargetPolicy::Ssr)?;
    Ok(PreparedSsr { region, analysis })
}

#[cfg(test)]
mod tests;
