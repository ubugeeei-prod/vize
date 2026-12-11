//! The component's instance and checked component type named after its file.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-component-display-names/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-component-display-names/receipt.json"
        ),
        "cd1cf31d0d6aa77167eb553ec969f532955754cc6ab8dea40db65ff01327f4ad",
        14700,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-component-display-names/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-mixed-vue2/successor-component-display-names/receipt.json"
        ),
        "a30fccab2f5de1e6ef54b7735e073983d5c33ebf48cb286cb67a2ac21acc1292",
        14700,
        predecessor,
        successor,
    );
    successor
}
