//! Full transform catalogue for a source requiring the existing legalizer.

use vize_l0::pass::{PassDesc, Pipeline};
use vize_l1_to_l2::pass::MandatoryObligations;
pub use vize_l1_to_l2::pass::legacy::{DESC, NAME, run};

/// Vue 2's pipeline: this pass, then the Vue 3 table.
pub const LEGACY_PASSES: &[PassDesc] = &[
    DESC,
    super::vslot::DESC,
    super::vmodel::DESC,
    super::hoist::DESC,
    super::cfg::DESC,
];

/// The planned pipeline over [`LEGACY_PASSES`].
pub const LEGACY: Pipeline = Pipeline::new(super::L2_STAGE, LEGACY_PASSES);

// Five passes, four walks: the two optional analyses share the last one.
const _: () = assert!(LEGACY.group_count() == 4);
const _: () = assert!(!LEGACY.is_fully_serialized());

/// Vue 3 is the 4-pass table; every legacy dialect prepends this pass.
#[must_use]
pub const fn pipeline_for(obligations: MandatoryObligations) -> Pipeline {
    if obligations.normalization() {
        LEGACY
    } else {
        super::TRANSFORM
    }
}

#[cfg(test)]
mod tests {
    use super::super::{TRANSFORM, TRANSFORM_PASSES};
    use super::{DESC, LEGACY, LEGACY_PASSES, pipeline_for};
    use vize_l0::config::VueVersion;
    use vize_l0::pass::{Fusability, PassKind, Preserved};
    use vize_l0::{Allocator, Vec};
    use vize_l1_to_l2::{LegacyCaps, Lowered, pass::mandatory_obligations};
    use vize_l2::{artifact::L2TemplateParts, op::Region};

    fn selected(caps: LegacyCaps) -> super::MandatoryObligations {
        let allocator = Allocator::new();
        let lowered: Lowered<'_> = Lowered {
            allocator: &allocator,
            artifact: L2TemplateParts::new(
                "",
                Region {
                    ops: Vec::new_in(&&allocator),
                },
            ),
            op_count: 0,
            diagnostics: Default::default(),
            consumed_expressions: Default::default(),
            caps,
        };
        mandatory_obligations(&lowered)
    }

    #[test]
    fn vue3_keeps_the_four_pass_table() {
        assert_eq!(pipeline_for(selected(LegacyCaps::VUE3)), TRANSFORM);
        assert_eq!(TRANSFORM_PASSES.len(), 4);
    }

    #[test]
    fn vue2_prepends_the_legalizing_pass() {
        let caps = LegacyCaps::for_version(VueVersion::V2);
        assert_eq!(pipeline_for(selected(caps)), LEGACY);
        assert_eq!(LEGACY_PASSES.len(), 5);
        assert_eq!(LEGACY_PASSES[0], DESC);
        assert_eq!(DESC.name, "legacy-sugar");
        assert_eq!(DESC.kind, PassKind::MandatoryLowering);
        assert_eq!(DESC.fusability, Fusability::Barrier);
        assert_eq!(DESC.preserved, Preserved::NONE);
        assert_eq!(LEGACY.group_count(), 4);
    }
}
