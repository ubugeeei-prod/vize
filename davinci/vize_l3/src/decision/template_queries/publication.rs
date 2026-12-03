//! Publish the same owned provenance with a static spelling for each lattice value.
use super::StaticOwner;
use crate::decision::StaticLevel;
#[cfg(test)]
use crate::decision::static_owner::HoistEligibility;
use vize_l0::{Span, String, id::NodeId};
use vize_l2::provenance::{ProvenanceRecord, ProvenanceSink};

// The flags are indexed in the order they appear in the provenance record.
// A long CompactString constructed from a static literal borrows its bytes
// for the life of the program, including when records are cloned or moved.
macro_rules! descriptions {
    ($level:literal) => {
        [
            concat!("level=", $level, " props=false nested=false native=false"),
            concat!("level=", $level, " props=false nested=false native=true"),
            concat!("level=", $level, " props=false nested=true native=false"),
            concat!("level=", $level, " props=false nested=true native=true"),
            concat!("level=", $level, " props=true nested=false native=false"),
            concat!("level=", $level, " props=true nested=false native=true"),
            concat!("level=", $level, " props=true nested=true native=false"),
            concat!("level=", $level, " props=true nested=true native=true"),
        ]
    };
}

fn description(fact: StaticOwner) -> String {
    let spellings = match fact.static_level {
        StaticLevel::Dynamic => &descriptions!("not-static"),
        StaticLevel::DynamicText => &descriptions!("dynamic-text"),
        StaticLevel::Static => &descriptions!("fully-static"),
    };
    let flags = (usize::from(fact.hoist.props()) << 2)
        | (usize::from(fact.nested_static) << 1)
        | usize::from(fact.native_descendants);
    #[expect(
        clippy::indexing_slicing,
        reason = "three flag bits index eight spellings"
    )]
    String::const_new(spellings[flags])
}

pub(super) fn record(
    provenance: &mut impl ProvenanceSink,
    id: NodeId,
    owner: &str,
    span: Span,
    fact: StaticOwner,
) {
    provenance.record(|| ProvenanceRecord {
        rule: vize_l0::String::from("pass.hoist-static.fact"),
        node: Some(id),
        before: vize_l0::String::from(owner),
        after: description(fact),
        span,
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_description_preserves_the_original_bytes_and_uses_static_storage() {
        for (level, name) in [
            (StaticLevel::Dynamic, "not-static"),
            (StaticLevel::DynamicText, "dynamic-text"),
            (StaticLevel::Static, "fully-static"),
        ] {
            for flags in 0..16 {
                let fact = StaticOwner {
                    static_level: level,
                    hoist: match (level == StaticLevel::Static, flags & 4 != 0) {
                        (false, false) => HoistEligibility::None,
                        (false, true) => HoistEligibility::Props,
                        (true, false) => HoistEligibility::Subtree,
                        (true, true) => HoistEligibility::SubtreeAndProps,
                    },
                    nested_static: flags & 2 != 0,
                    native_descendants: flags & 1 != 0,
                    foreign: flags & 8 != 0,
                };
                let expected = vize_l0::cstr!(
                    "level={name} props={} nested={} native={}",
                    fact.hoist.props(),
                    fact.nested_static,
                    fact.native_descendants
                );
                assert_eq!(description(fact).as_static_str(), Some(expected.as_str()));
            }
        }
    }
}
