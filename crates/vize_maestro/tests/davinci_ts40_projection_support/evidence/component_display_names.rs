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
        "5823ec373cb46daf02c1af17fbebcef5fbbee47b2cf12fba6215eea1bc6146ca",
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
        "2f5e4430089ebecb702fd46c9156e08ee38a51e66783038e7e3e3cd06f848a75",
        14700,
        predecessor,
        successor,
    );
    successor
}
