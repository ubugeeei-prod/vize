//! Intersected wrapper props, layered after the required TSX keys.
use super::receipt::authenticate_successor_receipt;

pub(super) fn slots(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-options-api-slots/successor-wrapper-props/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!(
            "../fixtures/public-instance-options-api-slots/successor-wrapper-props/receipt.json"
        ),
        "0338edf432f206e635cbf97340757b6a5059408e67c3bea0f1657153c5e182e2",
        14168,
        predecessor,
        successor,
    );
    successor
}

pub(super) fn mixed_vue2(predecessor: &'static str) -> &'static str {
    let successor = include_str!(
        "../fixtures/public-instance-mixed-vue2/successor-wrapper-props/projection-record.txt"
    );
    authenticate_successor_receipt(
        include_str!("../fixtures/public-instance-mixed-vue2/successor-wrapper-props/receipt.json"),
        "19292dbe3910bece72a1db699e9925f13e4edc8180fa099240803cdd9781bf52",
        14168,
        predecessor,
        successor,
    );
    successor
}
