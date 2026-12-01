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
        "0274d6ac46922d316b955ca9def2cf4546589cfe19c963b7488e305ee624e4d1",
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
        "714033fb5522c8ca3b1760ba1f4be0a64cebcaf2af3933045d3666596081c58c",
        14168,
        predecessor,
        successor,
    );
    successor
}
