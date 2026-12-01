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
        "35e9b96592f786759114d69817fcd9d5fd4751b0faec8f11e4fa33c33ada8f2c",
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
        "048db8e0f5664382e198b6c69a4c6001c15a491907b3dabbe148d015f7a5be12",
        14168,
        predecessor,
        successor,
    );
    successor
}
