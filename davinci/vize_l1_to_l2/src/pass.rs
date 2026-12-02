//! Conversion-owned mandatory legalization and source fact adapters.
//! Shared optimization orchestration is owned above L2 by L4 DOM analysis.

use crate::lower::Lowered;
use vize_l0::pass::PassFailure;
use vize_l2::provenance::ProvenanceSink;

pub mod cfg;
pub mod legacy;
mod mandatory;
#[cfg(feature = "original-template-queries")]
pub mod template;
pub mod vfor;
pub mod vif;
pub mod vmodel;
pub mod vslot;
pub(crate) mod walk;

pub use cfg::{ComplexityAnalysis, Contribution, DecisionKind};
pub use mandatory::{MandatoryObligations, mandatory_obligations};
pub use vfor::{ForFacts, ForName};
pub use vif::{BranchKey, BranchKeyKind, IfAnalysis};
pub use vmodel::{ModelAnalysis, ModelFault};
pub use vslot::{SlotAnalysis, SlotCarrier, SlotGroup, SlotName, SlotParams};

/// Stable schema-1 pass attribution, independent of physical pass ownership.
pub const L2_STAGE: &str = "s2";

/// Keep the conversion's existing diagnostic identity for an invalid pass plan.
pub fn report_failure(lowered: &mut Lowered<'_, impl ProvenanceSink>, failure: PassFailure) {
    lowered.diagnostics.push(crate::exemptions::lowering(
        vize_l0::Span::new(0, 0),
        failure.reason,
    ));
}
