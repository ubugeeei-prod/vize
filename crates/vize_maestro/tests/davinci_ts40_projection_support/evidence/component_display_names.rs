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
        "d7bc0bab2cae1fccbe7b9002ec782caea16b24296c793d04b2679aa2d9396dfc",
        0,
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
        "58727692ee224b14919c69fbf8c2d63f6b715f21d0f67c076a6ebc380aebeac2",
        0,
        predecessor,
        successor,
    );
    successor
}
