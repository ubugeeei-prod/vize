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
        "c1ab1fc6152962c11ee1c8e6cd4937edc659ae552cc4b39514538bf262d3221f",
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
        "375445d90c1a69a47a0550ea3bbad5491efe67aa60d5e6d69cef49eaa4fbe296",
        14700,
        predecessor,
        successor,
    );
    successor
}
