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
        "a1857087c0fb67ca7cbab79847656e7025b24957d47561411cddbacd914ced9a",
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
        "8f3ca71702e9457274faa66d38f3d8bc2e91486cf56f83418402ae466d5d0982",
        14168,
        predecessor,
        successor,
    );
    successor
}
