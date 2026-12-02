//! Original-region custody issued only by the immutable TSRX lower completion.

use super::{TsrxL2Templates, TsrxRegion};
use crate::artifact::L2Template;
use vize_l0::Span;

/// A neutral borrowed region of its genuine immutable lower owner.
///
/// Only `TsrxL2Templates::original_regions` issues this capability. Raw artifacts,
/// sources and spans cannot be independently paired into original custody.
///
/// Even two genuine owners cannot be rebound by a consumer:
/// ```compile_fail
/// use vize_l2::{OriginalRegion, lang::tsrx::TsrxL2Templates};
/// fn foreign<'o, 'a>(owner: &'o TsrxL2Templates<'a>, other: &'o TsrxL2Templates<'a>)
///     -> OriginalRegion<'o, 'a> {
///     OriginalRegion { owner, region: &other.regions()[0] }
/// }
/// ```
/// A detached region cannot mint this capability:
/// ```compile_fail
/// use vize_l2::{OriginalRegion, lang::tsrx::TsrxRegion};
/// fn detached(region: TsrxRegion<'_>) { let _ = OriginalRegion::from(region); }
/// ```
/// The actual lower owner stays borrowed:
/// ```compile_fail
/// use vize_l2::lang::tsrx::TsrxL2Templates;
/// fn release(owner: TsrxL2Templates<'_>) {
///     let region = owner.original_regions().next().unwrap();
///     drop(owner);
///     let _ = region.artifact();
/// }
/// ```
pub struct OriginalRegion<'owner, 'arena> {
    owner: &'owner TsrxL2Templates<'arena>,
    region: &'owner TsrxRegion<'arena>,
}

impl<'owner, 'arena> OriginalRegion<'owner, 'arena> {
    /// The sole issuer traverses its own borrowed slice; no region can be supplied.
    pub(super) fn issued_by(
        owner: &'owner TsrxL2Templates<'arena>,
    ) -> impl ExactSizeIterator<Item = Self> + 'owner {
        owner
            .regions
            .iter()
            .map(move |region| Self { owner, region })
    }

    #[must_use]
    pub fn artifact(&self) -> &'owner L2Template<'arena> {
        self.region.artifact()
    }

    #[must_use]
    pub fn source(&self) -> &'arena str {
        self.owner.module.program().source_text
    }

    #[must_use]
    pub fn span(&self) -> Span {
        self.region.span()
    }
}

#[cfg(test)]
mod tests;
