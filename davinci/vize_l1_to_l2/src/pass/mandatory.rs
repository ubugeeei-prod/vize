//! Select mandatory conversion work from the actual lowered owner's policy.

use crate::Lowered;

/// Selected mandatory work, without retaining raw framework capabilities.
/// Its private fields are published only by the conversion boundary.
///
/// ```compile_fail
/// use vize_l1_to_l2::pass::MandatoryObligations;
/// let detached = MandatoryObligations {
///     normalization: true, slot_classification: false, model_diagnostics: false,
/// };
/// ```
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MandatoryObligations {
    normalization: bool,
    slot_classification: bool,
    model_diagnostics: bool,
}

impl MandatoryObligations {
    #[must_use]
    #[inline]
    pub const fn normalization(self) -> bool {
        self.normalization
    }
    #[must_use]
    #[inline]
    pub const fn slot_classification(self) -> bool {
        self.slot_classification
    }
    #[must_use]
    #[inline]
    pub const fn model_diagnostics(self) -> bool {
        self.model_diagnostics
    }
}

/// Resolve the mandatory obligations at this conversion boundary.
/// Normalization remains a policy obligation even when no matching source op
/// was lowered. Call again after normalization when consuming its new families.
#[must_use]
#[inline]
pub fn mandatory_obligations<P>(lowered: &Lowered<'_, P>) -> MandatoryObligations {
    MandatoryObligations {
        normalization: lowered.caps.needs_sugar(),
        slot_classification: lowered.artifact.features.has_slot_carriers(),
        model_diagnostics: lowered.artifact.features.has_model_bindings(),
    }
}

#[cfg(test)]
mod tests {
    use super::mandatory_obligations;
    use crate::{LegacyCaps, Lowered};
    use vize_l0::{Allocator, Vec};
    use vize_l2::{artifact::L2TemplateParts, op::Region};

    #[test]
    fn each_normalization_capability_keeps_its_obligation_without_matching_ops() {
        let allocator = Allocator::new();
        for caps in [
            LegacyCaps {
                supports_filters: true,
                ..LegacyCaps::VUE3
            },
            LegacyCaps {
                scoped_slot_attrs: true,
                ..LegacyCaps::VUE3
            },
            LegacyCaps {
                v2_event_sugar: true,
                ..LegacyCaps::VUE3
            },
        ] {
            let lowered: Lowered<'_> = Lowered {
                allocator: &allocator,
                artifact: L2TemplateParts::new(
                    "",
                    Region {
                        ops: Vec::new_in(&allocator),
                    },
                ),
                op_count: 0,
                diagnostics: Default::default(),
                consumed_expressions: Default::default(),
                caps,
            };
            let selected = mandatory_obligations(&lowered);
            assert!(selected.normalization());
            assert!(!selected.slot_classification());
            assert!(!selected.model_diagnostics());
        }
    }
}
