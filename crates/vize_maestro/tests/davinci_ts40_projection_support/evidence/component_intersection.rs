//! The authenticated complete intersection-metadata successor, with all old packets retained.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let predecessor = super::unextracted_options_props::slots(predecessor);
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-component-intersection-13689/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-component-intersection-13689/receipt.json"
        ),
        "253d96426ae5e15e2db4a3653fa00b46cbba530d742311ba4cf759c9818b9e57",
        13912,
        predecessor,
        successor,
    );
    let unowned = |record: &str| {
        record
            .lines()
            .filter(|line| {
                !["text=", "pre-rewrite-text=", "import-source-map-probes="]
                    .iter()
                    .any(|key| line.starts_with(key))
            })
            .map(|line| {
                if ["mappings=", "semantic-links=", "authored-hits="]
                    .iter()
                    .any(|key| line.starts_with(key))
                {
                    line.split_once(':').unwrap().0
                } else {
                    line
                }
            })
            .collect::<Vec<_>>()
            .join("\n")
    };
    assert_eq!(
        unowned(predecessor),
        unowned(successor),
        "diagnostics, status, anchors and authored input retain every value"
    );
    successor
}
